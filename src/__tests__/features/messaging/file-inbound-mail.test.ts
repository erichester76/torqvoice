// @vitest-environment node
/**
 * The rules shared by every inbound mail transport after it has resolved the
 * workshop and fetched the bytes: dedupe by provider id or Message-ID,
 * sender filtering, workshop scoping and where the notification opens.
 */
import { simpleParser } from 'mailparser'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { db, notify, store, isRestoring } = vi.hoisted(() => ({
  db: {
    emailMessage: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    customer: { findFirst: vi.fn() },
  },
  notify: vi.fn(async () => undefined),
  store: vi.fn(async () => []),
  isRestoring: vi.fn(() => false),
}))

vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/lib/backup/freeze', () => ({ isRestoring }))

import {
  fileInboundMail,
  type InboundMailInput,
  type ReceiveOutcome,
} from '@/features/messaging/Lib/inboundMail.server'

const reasonOf = (result: ReceiveOutcome) =>
  result.outcome === 'dropped' ? result.reason : result.outcome

async function parsed(headers: string[]) {
  const raw = [
    'From: Kari Nordmann <Kari@Example.com>',
    'To: workshop@example.com',
    'Subject: Re: Invoice 2026-104',
    ...headers,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Looks good, paying today.',
    '',
  ].join('\r\n')
  return simpleParser(Buffer.from(raw, 'utf8'))
}

function input(overrides: Partial<InboundMailInput> = {}): InboundMailInput {
  return {
    organizationId: 'org_1',
    providerMessageId: 'imap:conn_1:abc',
    parsed: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  isRestoring.mockReturnValue(false)
  db.emailMessage.findUnique.mockResolvedValue(null)
  db.emailMessage.findFirst.mockResolvedValue(null)
  db.emailMessage.findMany.mockResolvedValue([])
  db.emailMessage.create.mockResolvedValue({ id: 'em_1', customerId: null })
  db.customer.findFirst.mockResolvedValue(null)
  store.mockResolvedValue([])
})

describe('fileInboundMail', () => {
  it('does not file a duplicate provider id', async () => {
    db.emailMessage.findUnique.mockResolvedValue({ id: 'em_0' })
    const mail = await parsed(['Message-ID: <abc@mail.example.com>'])

    await expect(fileInboundMail(input({ parsed: mail }), { store, notify })).resolves.toEqual({
      outcome: 'dropped',
      reason: 'already filed',
    })
    expect(db.emailMessage.create).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('drops automated mail and virus failures', async () => {
    const auto = await parsed([
      'Message-ID: <auto@mail.example.com>',
      'Auto-Submitted: auto-replied',
    ])
    expect(
      await fileInboundMail(input({ providerMessageId: 'imap:conn_1:auto', parsed: auto }), {
        store,
        notify,
      })
    ).toEqual({ outcome: 'dropped', reason: 'automated mail' })

    const normal = await parsed(['Message-ID: <virus@mail.example.com>'])
    expect(
      await fileInboundMail(
        input({ providerMessageId: 'imap:conn_1:virus', parsed: normal, virusVerdict: 'FAIL' }),
        { store, notify }
      )
    ).toEqual({ outcome: 'dropped', reason: 'virus verdict FAIL' })
    expect(db.emailMessage.create).not.toHaveBeenCalled()
  })

  it('drops a sender the transport identifies as the workshop itself', async () => {
    const mail = await parsed(['Message-ID: <own@mail.example.com>'])
    const ownSenderReason = vi.fn((address: string) =>
      address === 'kari@example.com' ? 'sent from an ignored address' : null
    )

    await expect(
      fileInboundMail(
        input({ providerMessageId: 'imap:conn_1:own', parsed: mail, ownSenderReason }),
        { store, notify }
      )
    ).resolves.toEqual({ outcome: 'dropped', reason: 'sent from an ignored address' })
    expect(ownSenderReason).toHaveBeenCalledWith('kari@example.com')
    expect(db.customer.findFirst).not.toHaveBeenCalled()
    expect(db.emailMessage.create).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('skips a mailed copy of what the workshop already sent when Message-ID dedupe is on', async () => {
    db.emailMessage.findFirst.mockResolvedValue({ id: 'em_outbound' })
    const mail = await parsed(['Message-ID: <ours@mail.example.com>'])

    await expect(
      fileInboundMail(
        input({
          providerMessageId: 'imap:conn_1:echo',
          parsed: mail,
          dedupeByMessageId: true,
        }),
        { store, notify }
      )
    ).resolves.toEqual({ outcome: 'dropped', reason: 'already filed' })
    expect(db.emailMessage.findFirst).toHaveBeenCalledWith({
      where: { organizationId: 'org_1', messageId: 'ours@mail.example.com' },
      select: { id: true },
    })
    expect(db.emailMessage.create).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('does not look up stored Message-IDs unless the transport asked for it', async () => {
    db.emailMessage.findFirst.mockResolvedValue({ id: 'em_outbound' })
    const mail = await parsed(['Message-ID: <customer@mail.example.com>'])
    db.emailMessage.create.mockResolvedValue({ id: 'em_1', customerId: null })

    await fileInboundMail(input({ parsed: mail }), { store, notify })

    expect(db.emailMessage.findFirst).not.toHaveBeenCalled()
    expect(db.emailMessage.create).toHaveBeenCalledTimes(1)
  })

  it('files only for the connection workshop and notifies the thread under the matching sender', async () => {
    const mail = await parsed(['Message-ID: <abc@mail.example.com>'])
    db.customer.findFirst.mockResolvedValue({ id: 'cust_other', name: 'Other workshop customer' })
    db.emailMessage.create.mockResolvedValue({ id: 'em_1', customerId: 'cust_other' })

    const result = await fileInboundMail(
      input({
        organizationId: 'org_1',
        providerMessageId: 'imap:conn_1:abc',
        parsed: mail,
      }),
      { store, notify }
    )

    expect(result).toEqual({ outcome: 'filed', id: 'em_1', organizationId: 'org_1' })
    expect(db.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org_1',
          email: { equals: 'kari@example.com', mode: 'insensitive' },
        },
      })
    )
    expect(db.emailMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: 'org_1',
          address: 'kari@example.com',
          providerMessageId: 'imap:conn_1:abc',
        }),
      })
    )
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        type: 'email_inbound',
        entityType: 'email_message',
        entityId: 'em_1',
        entityUrl: '/messages?channel=email&customerId=cust_other',
      })
    )
  })

  it('files a stranger under their address with the contact link', async () => {
    const mail = await parsed(['Message-ID: <new@mail.example.com>'])
    const raw = [
      'From: Someone <new@example.org>',
      'To: workshop@example.com',
      'Subject: Question',
      'Message-ID: <new@mail.example.com>',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Hello!',
      '',
    ].join('\r\n')
    const stranger = await simpleParser(Buffer.from(raw, 'utf8'))

    await fileInboundMail(input({ parsed: stranger }), { store, notify })

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        entityUrl: '/messages?channel=email&contact=new%40example.org',
      })
    )
    // A normal customer mail still has the customer link.
    db.emailMessage.create.mockResolvedValue({ id: 'em_2', customerId: 'cust_1' })
    db.customer.findFirst.mockResolvedValue({ id: 'cust_1', name: 'Kari Nordmann' })
    await fileInboundMail(input({ parsed: mail }), { store, notify })
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        entityUrl: '/messages?channel=email&customerId=cust_1',
      })
    )
  })
})
