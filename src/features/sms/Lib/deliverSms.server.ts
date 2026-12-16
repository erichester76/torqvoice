import 'server-only'
import { db } from '@/lib/db'
import { markInvoiceSent, markQuoteSent } from '@/lib/document-lock.server'
import { isMessengerAddress, messengerAddress } from '@/lib/messenger-address'
import { getOrgSmsPhoneNumber, SmsCountryRefusedError, sendOrgSms } from '@/lib/sms'
import { channelSettings } from '@/features/integrations/Lib/messaging'
import { ORG_SMS_KEYS } from '@/features/sms/Schema/smsSettingsSchema'
import { smsRefusalForPerson } from './smsRefusalText.server'

export interface DeliverSmsInput {
  /** E.164 number, or a Twilio Messenger address `messenger:<id>`. */
  to: string
  body: string
  /** Whose conversation the text belongs in, when it belongs in one. */
  customerId?: string | null
  relatedEntityType?: string
  relatedEntityId?: string
}

/**
 * Sends one text and keeps a record of it, sent or failed.
 *
 * Shared by the two ways a text leaves a workshop: to a customer on file, and
 * to a number typed into a send dialog for a job that has no customer yet.
 */
async function messengerSender(organizationId: string): Promise<string | null> {
  const settings = await channelSettings(organizationId, 'sms')
  return messengerAddress(settings.get(ORG_SMS_KEYS.SMS_TWILIO_MESSENGER_PAGE_ID))
}

export async function deliverSms(organizationId: string, input: DeliverSmsInput) {
  const messenger = isMessengerAddress(input.to)
  const fromNumber = messenger
    ? await messengerSender(organizationId)
    : await getOrgSmsPhoneNumber(organizationId)
  if (!fromNumber) {
    throw new Error(
      messenger
        ? 'Set the Facebook Page ID on the Twilio connection before replying on Messenger.'
        : 'SMS phone number is not configured'
    )
  }
  const to = messenger ? (messengerAddress(input.to) ?? input.to) : input.to

  // Create the message record first
  const message = await db.smsMessage.create({
    data: {
      direction: 'outbound',
      fromNumber,
      toNumber: to,
      body: input.body,
      status: 'queued',
      organizationId,
      customerId: input.customerId ?? null,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
    },
  })

  try {
    const result = await sendOrgSms(organizationId, { to, body: input.body })

    await db.smsMessage.update({
      where: { id: message.id },
      data: { status: 'sent', providerMsgId: result.providerMsgId },
    })

    // These entity types are set only by the send dialogs, whose SMS
    // carries the document's link: texting it is a way of sending the
    // document, so it counts for "lock when sent". Plain conversations
    // and reminders carry no entity type and stamp nothing.
    if (input.relatedEntityType === 'invoice' && input.relatedEntityId) {
      await markInvoiceSent(input.relatedEntityId, organizationId)
    } else if (input.relatedEntityType === 'quote' && input.relatedEntityId) {
      await markQuoteSent(input.relatedEntityId, organizationId)
    }

    return { id: message.id, to: result.to }
  } catch (error) {
    // The plan saying no is not a failed send: nothing was attempted, so
    // no failed message is left in the thread, and the refusal goes up as
    // it is so the screen can offer the upgrade instead of an error.
    if (error instanceof Error && error.name === 'FeatureGatedError') {
      await db.smsMessage.delete({ where: { id: message.id } }).catch(() => null)
      throw error
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error'

    await db.smsMessage.update({
      where: { id: message.id },
      data: { status: 'failed', errorMessage },
    })

    // The country is not open on the account: a plain sentence in the
    // person's language, saying what they can do about it, instead of the
    // provider's wording.
    if (error instanceof SmsCountryRefusedError) throw await smsRefusalForPerson(error)

    throw new Error(`Failed to send SMS: ${errorMessage}`)
  }
}
