'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/lib/db'
import { PermissionAction, PermissionSubject } from '@/lib/permissions'
import { withAuth } from '@/lib/with-auth'
import { SHORT_TEXT_MAX_LENGTH } from '@/lib/input-limits'
import { isMessengerAddress, normalizeMessengerPsid } from '@/lib/messenger-address'
import { claimMessengerMessagesForCustomer, claimSmsMessagesForCustomer } from '@/lib/sms-inbound'
import { isPhoneNumber } from '@/features/customers/Lib/phoneNumber'

const attachSenderSchema = z.object({
  contact: z.string().trim().min(1).max(SHORT_TEXT_MAX_LENGTH),
  channel: z.enum(['sms', 'messenger']),
  customerId: z.string().trim().min(1),
  /** Only for SMS: staff agreed to replace a phone number already on file. */
  replacePhone: z.boolean().optional(),
})

export type AttachSenderResult =
  | {
      status: 'attached'
      customer: { id: string; name: string }
      contact: string
      claimed: number
    }
  | {
      status: 'phone-confirmation'
      customer: { id: string; name: string }
      existingPhone: string
    }

/** Which unique index refused the write, so a duplicate Messenger id is not called a phone problem. */
function uniqueCustomerMessage(err: unknown): string | null {
  if (!err || typeof err !== 'object' || (err as { code?: string }).code !== 'P2002') return null
  const target = (err as { meta?: { target?: unknown } }).meta?.target
  const fields = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : []
  if (fields.some((field) => field.includes('messengerPsid'))) {
    return 'Another customer already has this Messenger id'
  }
  return 'Customer number is already in use'
}

/**
 * Files an unknown SMS or Messenger sender under a customer already on file.
 *
 * The customer is read inside the signed-in workshop, so an id from another
 * workshop is not found rather than edited. Messenger saves the page-scoped id
 * in its own field; SMS saves the number as the customer's phone, asking
 * first when that would replace a number the customer already has.
 *
 * The messages waiting under the unknown address are claimed for the customer
 * so the open thread moves under them. A phone confirmation changes nothing
 * until staff accept it.
 */
export async function attachSenderToCustomer(input: unknown) {
  return withAuth(
    async ({ organizationId }): Promise<AttachSenderResult> => {
      const { contact, channel, customerId, replacePhone } = attachSenderSchema.parse(input)

      let psid: string | null = null
      if (channel === 'messenger') {
        if (!isMessengerAddress(contact)) throw new Error('Not a Messenger address')
        psid = normalizeMessengerPsid(contact)
        if (!psid) throw new Error('Not a Messenger address')
      } else {
        if (isMessengerAddress(contact)) throw new Error('Not a phone number')
        if (!isPhoneNumber(contact)) throw new Error('Not a phone number')
      }

      const customer = await db.customer.findFirst({
        where: { id: customerId, organizationId },
        select: { id: true, name: true, phone: true, messengerPsid: true },
      })
      if (!customer) throw new Error('Customer not found')

      if (channel === 'messenger') {
        if (customer.messengerPsid !== psid) {
          try {
            const updated = await db.customer.updateMany({
              where: { id: customer.id, organizationId },
              data: { messengerPsid: psid },
            })
            if (updated.count === 0) throw new Error('Customer not found')
          } catch (err: unknown) {
            const taken = uniqueCustomerMessage(err)
            if (taken) throw new Error(taken)
            throw err
          }
        }
        const { claimed } = await claimMessengerMessagesForCustomer(
          organizationId,
          customer.id,
          psid
        )
        revalidatePath('/customers')
        revalidatePath(`/customers/${customer.id}`)
        revalidatePath('/messages')
        return {
          status: 'attached',
          customer: { id: customer.id, name: customer.name },
          contact,
          claimed,
        }
      }

      const existingPhone = customer.phone?.trim() ?? ''
      if (existingPhone && existingPhone !== contact && !replacePhone) {
        return {
          status: 'phone-confirmation',
          customer: { id: customer.id, name: customer.name },
          existingPhone,
        }
      }

      if (customer.phone !== contact) {
        const updated = await db.customer.updateMany({
          where: { id: customer.id, organizationId },
          data: { phone: contact },
        })
        if (updated.count === 0) throw new Error('Customer not found')
      }
      const { claimed } = await claimSmsMessagesForCustomer(organizationId, customer.id, contact)
      revalidatePath('/customers')
      revalidatePath(`/customers/${customer.id}`)
      revalidatePath('/messages')
      return {
        status: 'attached',
        customer: { id: customer.id, name: customer.name },
        contact,
        claimed,
      }
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.CUSTOMERS },
      ],
      audit: ({ result }) =>
        result.status === 'attached'
          ? {
              action: 'customer.attachSender',
              entity: 'Customer',
              entityId: result.customer.id,
              details: {
                key: 'customer_attachSender',
                params: { name: result.customer.name, from: result.contact },
              },
              metadata: {
                customerId: result.customer.id,
                contact: result.contact,
                claimed: result.claimed,
              },
            }
          : null,
    }
  )
}
