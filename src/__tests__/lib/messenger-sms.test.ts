/**
 * @vitest-environment node
 *
 * A Messenger reply is a Twilio message whose From and To are `messenger:<id>`.
 * Phone numbers keep their E.164 path, including Vonage and Telnyx.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const channelSettings = vi.fn()
vi.mock('@/features/integrations/Lib/messaging', () => ({
  channelSettings: (...args: unknown[]) => channelSettings(...args),
}))

vi.mock('@/lib/db', () => ({
  db: {
    appSetting: { findUnique: vi.fn(async () => ({ value: '+1' })) },
  },
}))

const { sendOrgSms } = await import('@/lib/sms')

const twilio = new Map<string, string>([
  ['sms.provider', 'twilio'],
  ['sms.phoneNumber', '+15550001111'],
  ['sms.twilio.accountSid', 'ACown'],
  ['sms.twilio.authToken', 'own-token'],
  ['sms.twilio.messengerPageId', '111222333'],
])

let sent: { url: string; from: string; to: string; body: string }[] = []

const fetchMock = vi.fn(
  async (url: string, init?: { body?: string; headers?: Record<string, string> }) => {
    const body = init?.body ?? ''
    if (String(url).includes('api.twilio.com')) {
      const params = new URLSearchParams(body)
      sent.push({
        url: String(url),
        from: params.get('From') ?? '',
        to: params.get('To') ?? '',
        body: params.get('Body') ?? '',
      })
      return { ok: true, statusText: 'OK', json: async () => ({ sid: 'SM1', status: 'queued' }) }
    }
    if (String(url).includes('nexmo.com')) {
      const json = JSON.parse(body) as { from: string; to: string; text: string }
      sent.push({ url: String(url), from: json.from, to: json.to, body: json.text })
      return {
        ok: true,
        statusText: 'OK',
        json: async () => ({ messages: [{ 'message-id': 'v1', status: '0' }] }),
      }
    }
    const json = JSON.parse(body) as { from: string; to: string; text: string }
    sent.push({ url: String(url), from: json.from, to: json.to, body: json.text })
    return { ok: true, statusText: 'OK', json: async () => ({ data: { id: 'tel1' } }) }
  }
)

vi.stubGlobal('fetch', fetchMock)

beforeEach(() => {
  sent = []
  fetchMock.mockClear()
  channelSettings.mockReset().mockResolvedValue(twilio)
})

describe('sendOrgSms to Messenger', () => {
  it('sends From the Facebook Page and To the page-scoped id, without E.164', async () => {
    const result = await sendOrgSms('org', { to: 'messenger:15551234567', body: 'It is ready' })

    expect(result).toEqual({ providerMsgId: 'SM1', to: 'messenger:15551234567' })
    expect(sent).toEqual([
      {
        url: 'https://api.twilio.com/2010-04-01/Accounts/ACown/Messages.json',
        from: 'messenger:111222333',
        to: 'messenger:15551234567',
        body: 'It is ready',
      },
    ])
  })

  it('accepts a Page id that was pasted with the messenger: prefix', async () => {
    channelSettings.mockResolvedValue(
      new Map([...twilio, ['sms.twilio.messengerPageId', 'messenger:111222333']])
    )

    await sendOrgSms('org', { to: 'messenger:4242', body: 'Hi' })

    expect(sent[0]?.from).toBe('messenger:111222333')
    expect(sent[0]?.to).toBe('messenger:4242')
  })

  it('refuses a Messenger reply when no Facebook Page is configured', async () => {
    channelSettings.mockResolvedValue(
      new Map([...twilio].filter(([key]) => key !== 'sms.twilio.messengerPageId'))
    )

    await expect(sendOrgSms('org', { to: 'messenger:4242', body: 'Hi' })).rejects.toThrow(/Page/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still normalises a phone number and sends it from the SMS number', async () => {
    const result = await sendOrgSms('org', { to: '5551234567', body: 'Ready' })

    expect(result.to).toBe('+15551234567')
    expect(sent).toEqual([
      {
        url: 'https://api.twilio.com/2010-04-01/Accounts/ACown/Messages.json',
        from: '+15550001111',
        to: '+15551234567',
        body: 'Ready',
      },
    ])
  })
})

describe('Vonage and Telnyx stay phone-only', () => {
  it('sends a Vonage text as digits and refuses a Messenger address', async () => {
    channelSettings.mockResolvedValue(
      new Map([
        ['sms.provider', 'vonage'],
        ['sms.phoneNumber', '+15550001111'],
        ['sms.vonage.apiKey', 'key'],
        ['sms.vonage.apiSecret', 'secret'],
      ])
    )

    const result = await sendOrgSms('org', { to: '+15551234567', body: 'Ready' })
    expect(result.to).toBe('+15551234567')
    expect(sent).toEqual([
      {
        url: 'https://rest.nexmo.com/sms/json',
        from: '15550001111',
        to: '15551234567',
        body: 'Ready',
      },
    ])

    sent = []
    fetchMock.mockClear()
    await expect(sendOrgSms('org', { to: 'messenger:4242', body: 'Hi' })).rejects.toThrow(/Twilio/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends a Telnyx text in E.164 and refuses a Messenger address', async () => {
    channelSettings.mockResolvedValue(
      new Map([
        ['sms.provider', 'telnyx'],
        ['sms.phoneNumber', '+15550001111'],
        ['sms.telnyx.apiKey', 'key'],
      ])
    )

    const result = await sendOrgSms('org', { to: '+15551234567', body: 'Ready' })
    expect(result.to).toBe('+15551234567')
    expect(sent[0]).toMatchObject({ from: '+15550001111', to: '+15551234567', body: 'Ready' })

    sent = []
    fetchMock.mockClear()
    await expect(sendOrgSms('org', { to: 'messenger:4242', body: 'Hi' })).rejects.toThrow(/Twilio/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
