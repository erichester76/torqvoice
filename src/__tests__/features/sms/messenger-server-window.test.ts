/**
 * @vitest-environment node
 *
 * Messenger replies are refused on the server before Twilio is called once
 * Meta's 24-hour reply window has elapsed, or when the customer has never
 * written on Messenger. The conversation also reports the customer's phone
 * and the last inbound Messenger message so the UI can count down and suggest
 * SMS as an alternative.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { db, deliverSms, requireFeature } = vi.hoisted(() => ({
  db: {
    customer: { findFirst: vi.fn() },
    smsMessage: { findMany: vi.fn(), findFirst: vi.fn() },
  },
  deliverSms: vi.fn(),
  requireFeature: vi.fn(),
}))

vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/lib/with-auth', () => ({
  withAuth: async (fn: (ctx: { organizationId: string; userId: string }) => Promise<unknown>) => {
    try {
      return { success: true, data: await fn({ organizationId: 'org-1', userId: 'user-1' }) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  },
}))
vi.mock('@/lib/features', () => ({ requireFeature }))
vi.mock('@/lib/demo', () => ({ demoGuard: vi.fn() }))
vi.mock('@/features/sms/Lib/deliverSms.server', () => ({ deliverSms }))
vi.mock('@/features/customer-reference/Lib/invoiceGuard.server', () => ({
  assertInvoiceHasRequiredReference: vi.fn(),
}))
vi.mock('@/features/meters/Lib/requiredMeters.server', () => ({
  assertRequiredMetersRead: vi.fn(),
}))
vi.mock('@/lib/sms', () => ({
  getPlatformSmsAllowance: vi.fn(async () => null),
  normalizeOrgPhone: vi.fn(),
}))
vi.mock('@/features/sms/Lib/smsTemplateDefaults.server', () => ({
  smsTemplateDefaults: vi.fn(async () => ({})),
}))

const { getMessengerConversation, sendMessengerToCustomer } = await import(
  '@/features/sms/Actions/smsActions'
)

const NOW = new Date('2026-12-16T12:00:00.000Z')
const CUSTOMER = {
  id: 'cust-1',
  name: 'Ada Berg',
  messengerPsid: '424242',
  phone: '+4790000000',
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.clearAllMocks()
  requireFeature.mockResolvedValue(undefined)
  db.customer.findFirst.mockResolvedValue(CUSTOMER)
  db.smsMessage.findFirst.mockResolvedValue({ createdAt: new Date('2026-12-16T10:00:00.000Z') })
  deliverSms.mockResolvedValue({ id: 'msg-1', to: 'messenger:424242' })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sendMessengerToCustomer reply window', () => {
  it('sends inside the 24-hour window', async () => {
    const result = await sendMessengerToCustomer({ customerId: 'cust-1', body: 'Ready' })

    expect(result.success).toBe(true)
    expect(deliverSms).toHaveBeenCalledWith('org-1', {
      to: 'messenger:424242',
      body: 'Ready',
      customerId: 'cust-1',
    })
    expect(db.smsMessage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          customerId: 'cust-1',
          direction: 'inbound',
          OR: expect.arrayContaining([
            expect.objectContaining({ fromNumber: { startsWith: 'messenger:' } }),
          ]),
        }),
      })
    )
  })

  it('refuses before calling Twilio when the customer has never written on Messenger', async () => {
    db.smsMessage.findFirst.mockResolvedValue(null)

    const result = await sendMessengerToCustomer({ customerId: 'cust-1', body: 'Ready' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Messenger/)
    expect(result.error).toMatch(/24 hours/)
    expect(deliverSms).not.toHaveBeenCalled()
  })

  it('refuses before calling Twilio once 24 hours have elapsed', async () => {
    db.smsMessage.findFirst.mockResolvedValue({
      createdAt: new Date(NOW.getTime() - 24 * 60 * 60 * 1000),
    })

    const result = await sendMessengerToCustomer({ customerId: 'cust-1', body: 'Ready' })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Messenger/)
    expect(result.error).toMatch(/24 hours/)
    expect(deliverSms).not.toHaveBeenCalled()
  })
})

describe('getMessengerConversation window metadata', () => {
  it('returns the customer phone and last inbound Messenger message', async () => {
    db.smsMessage.findMany.mockResolvedValue([])

    const result = await getMessengerConversation('cust-1')

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      customerName: 'Ada Berg',
      customerPhone: '+4790000000',
      messengerPsid: '424242',
      lastInboundAt: new Date('2026-12-16T10:00:00.000Z'),
    })
  })

  it('returns no last inbound message when the customer has only received replies', async () => {
    db.smsMessage.findMany.mockResolvedValue([])
    db.smsMessage.findFirst.mockResolvedValue(null)

    const result = await getMessengerConversation('cust-1')

    expect(result.success).toBe(true)
    expect(result.data?.lastInboundAt).toBeNull()
  })
})
