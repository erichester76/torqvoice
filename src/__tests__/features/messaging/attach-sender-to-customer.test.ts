/**
 * Attaching an unknown SMS or Messenger sender to a customer already on file.
 *
 * The customer is looked up inside the signed-in workshop, the sender address
 * is saved on the field that belongs to its channel, and the messages waiting
 * under the unknown address move to that customer. An SMS number never
 * silently replaces a phone number the customer already has.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  customerFindFirst,
  customerUpdateMany,
  claimSmsMessagesForCustomer,
  claimMessengerMessagesForCustomer,
  revalidatePath,
} = vi.hoisted(() => ({
  customerFindFirst: vi.fn(),
  customerUpdateMany: vi.fn(),
  claimSmsMessagesForCustomer: vi.fn(),
  claimMessengerMessagesForCustomer: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    customer: {
      findFirst: customerFindFirst,
      updateMany: customerUpdateMany,
    },
  },
}))

// The real behaviour: a throw becomes a returned error.
vi.mock('@/lib/with-auth', () => ({
  withAuth: async (
    fn: (ctx: { organizationId: string; userId: string }) => Promise<unknown>,
    options?: { audit?: (args: { result: unknown }) => unknown }
  ) => {
    try {
      const data = await fn({ organizationId: 'org_1', userId: 'user_1' })
      options?.audit?.({ result: data })
      return { success: true, data }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  },
}))

vi.mock('@/lib/sms-inbound', () => ({
  claimSmsMessagesForCustomer: (...args: unknown[]) => claimSmsMessagesForCustomer(...args),
  claimMessengerMessagesForCustomer: (...args: unknown[]) =>
    claimMessengerMessagesForCustomer(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
}))

const { attachSenderToCustomer } = await import(
  '@/features/messaging/Actions/attachSenderToCustomer'
)

const ADA = { id: 'cust_1', name: 'Ada Berg', phone: null, messengerPsid: null }

beforeEach(() => {
  vi.clearAllMocks()
  customerFindFirst.mockResolvedValue(ADA)
  customerUpdateMany.mockResolvedValue({ count: 1 })
  claimSmsMessagesForCustomer.mockResolvedValue({ claimed: 2 })
  claimMessengerMessagesForCustomer.mockResolvedValue({ claimed: 3 })
})

describe('attaching a Messenger sender', () => {
  it('saves the page-scoped id and claims the Messenger thread for the customer', async () => {
    const result = await attachSenderToCustomer({
      contact: 'messenger:4242',
      channel: 'messenger',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({
      success: true,
      data: { status: 'attached', customer: { id: 'cust_1', name: 'Ada Berg' }, claimed: 3 },
    })
    expect(customerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cust_1', organizationId: 'org_1' },
      })
    )
    expect(customerUpdateMany).toHaveBeenCalledWith({
      where: { id: 'cust_1', organizationId: 'org_1' },
      data: { messengerPsid: '4242' },
    })
    expect(claimMessengerMessagesForCustomer).toHaveBeenCalledWith('org_1', 'cust_1', '4242')
    expect(claimSmsMessagesForCustomer).not.toHaveBeenCalled()
    expect(revalidatePath).toHaveBeenCalledWith('/messages')
  })

  it('does not overwrite the Messenger field when it already holds that id', async () => {
    customerFindFirst.mockResolvedValue({ ...ADA, messengerPsid: '4242' })

    const result = await attachSenderToCustomer({
      contact: 'messenger:4242',
      channel: 'messenger',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({ success: true, data: { status: 'attached' } })
    expect(customerUpdateMany).not.toHaveBeenCalled()
    expect(claimMessengerMessagesForCustomer).toHaveBeenCalledWith('org_1', 'cust_1', '4242')
  })

  it('refuses a Messenger id that belongs to another customer of the workshop', async () => {
    customerUpdateMany.mockRejectedValue({ code: 'P2002', meta: { target: ['messengerPsid'] } })

    const result = await attachSenderToCustomer({
      contact: 'messenger:4242',
      channel: 'messenger',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({
      success: false,
      error: 'Another customer already has this Messenger id',
    })
    expect(claimMessengerMessagesForCustomer).not.toHaveBeenCalled()
  })
})

describe('attaching an SMS sender', () => {
  it('saves the number to a customer with no phone and moves the texts', async () => {
    const result = await attachSenderToCustomer({
      contact: '+47 999 99 999',
      channel: 'sms',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({
      success: true,
      data: { status: 'attached', customer: { id: 'cust_1', name: 'Ada Berg' }, claimed: 2 },
    })
    expect(customerUpdateMany).toHaveBeenCalledWith({
      where: { id: 'cust_1', organizationId: 'org_1' },
      data: { phone: '+47 999 99 999' },
    })
    expect(claimSmsMessagesForCustomer).toHaveBeenCalledWith('org_1', 'cust_1', '+47 999 99 999')
    expect(claimMessengerMessagesForCustomer).not.toHaveBeenCalled()
  })

  it('asks before replacing a phone number the customer already has', async () => {
    customerFindFirst.mockResolvedValue({ ...ADA, phone: '+47 123 45 678' })

    const result = await attachSenderToCustomer({
      contact: '+47 999 99 999',
      channel: 'sms',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({
      success: true,
      data: {
        status: 'phone-confirmation',
        existingPhone: '+47 123 45 678',
        customer: { id: 'cust_1', name: 'Ada Berg' },
      },
    })
    expect(customerUpdateMany).not.toHaveBeenCalled()
    expect(claimSmsMessagesForCustomer).not.toHaveBeenCalled()
  })

  it('replaces the phone number once staff confirm it', async () => {
    customerFindFirst.mockResolvedValue({ ...ADA, phone: '+47 123 45 678' })

    const result = await attachSenderToCustomer({
      contact: '+47 999 99 999',
      channel: 'sms',
      customerId: 'cust_1',
      replacePhone: true,
    })

    expect(result).toMatchObject({ success: true, data: { status: 'attached', claimed: 2 } })
    expect(customerUpdateMany).toHaveBeenCalledWith({
      where: { id: 'cust_1', organizationId: 'org_1' },
      data: { phone: '+47 999 99 999' },
    })
    expect(claimSmsMessagesForCustomer).toHaveBeenCalledWith('org_1', 'cust_1', '+47 999 99 999')
  })

  it('does not ask to replace a phone that is already the sender’s number', async () => {
    customerFindFirst.mockResolvedValue({ ...ADA, phone: '+47 999 99 999' })

    const result = await attachSenderToCustomer({
      contact: '+47 999 99 999',
      channel: 'sms',
      customerId: 'cust_1',
    })

    expect(result).toMatchObject({ success: true, data: { status: 'attached', claimed: 2 } })
    expect(claimSmsMessagesForCustomer).toHaveBeenCalledWith('org_1', 'cust_1', '+47 999 99 999')
  })
})

describe('organization scope', () => {
  it('never attaches to a customer from another workshop', async () => {
    customerFindFirst.mockResolvedValue(null)

    const result = await attachSenderToCustomer({
      contact: 'messenger:4242',
      channel: 'messenger',
      customerId: 'other-org-customer',
    })

    expect(result).toMatchObject({ success: false, error: 'Customer not found' })
    expect(customerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'other-org-customer', organizationId: 'org_1' },
      })
    )
    expect(customerUpdateMany).not.toHaveBeenCalled()
    expect(claimMessengerMessagesForCustomer).not.toHaveBeenCalled()
    expect(claimSmsMessagesForCustomer).not.toHaveBeenCalled()
  })

  it('rejects a Messenger address sent as SMS and a phone sent as Messenger', async () => {
    const asSms = await attachSenderToCustomer({
      contact: 'messenger:4242',
      channel: 'sms',
      customerId: 'cust_1',
    })
    const asMessenger = await attachSenderToCustomer({
      contact: '+47 999 99 999',
      channel: 'messenger',
      customerId: 'cust_1',
    })

    expect(asSms.success).toBe(false)
    expect(asMessenger.success).toBe(false)
    expect(customerUpdateMany).not.toHaveBeenCalled()
    expect(claimSmsMessagesForCustomer).not.toHaveBeenCalled()
    expect(claimMessengerMessagesForCustomer).not.toHaveBeenCalled()
  })
})
