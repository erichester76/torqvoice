// @vitest-environment node
/**
 * The IMAP connector watches one mailbox per workshop and files what arrives
 * through the shared inbound-mail pipeline. These cover the connector's own
 * rules: baselining what was already there, stable provider ids, batching,
 * restore and demo guards, read flags, and keeping each connection's mail in
 * its own workshop.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type ImapTestState = {
  clients: Array<{ options: Record<string, unknown> }>
  connects: number
  logouts: number
  locks: string[]
  releases: number
  uidValidity: bigint
  uidNext: number
  searchReturn: number[] | false
  messages: Map<number, Buffer>
  missingUids: number[]
  searches: Array<{ query: unknown; options: unknown }>
  fetches: Array<{ seq: string; query: unknown; options: unknown }>
  flagCalls: Array<{ range: string; flags: string[]; options: unknown }>
  connectError: Error | null
}

type EmailRow = Record<string, unknown> & {
  id: string
  organizationId: string
  providerMessageId: string
  messageId: string | null
}

const { db, notify, store, isRestoring, demo, imap, rows, customers } = vi.hoisted(() => ({
  db: {
    emailMessage: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    customer: { findFirst: vi.fn() },
  },
  notify: vi.fn(async () => undefined),
  store: vi.fn(async () => []),
  isRestoring: vi.fn(() => false),
  demo: { enabled: false },
  imap: {
    clients: [],
    connects: 0,
    logouts: 0,
    locks: [],
    releases: 0,
    uidValidity: BigInt(42),
    uidNext: 101,
    searchReturn: [],
    messages: new Map(),
    missingUids: [],
    searches: [],
    fetches: [],
    flagCalls: [],
    connectError: null,
  } as ImapTestState,
  rows: [] as EmailRow[],
  customers: [] as Array<{ id: string; name: string; organizationId: string; email: string }>,
}))

vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/lib/notify', () => ({ notify }))
vi.mock('@/features/messaging/Lib/emailAttachments.server', () => ({
  storeEmailAttachments: store,
}))
vi.mock('@/lib/backup/freeze', () => ({ isRestoring }))
vi.mock('@/lib/demo', () => ({
  get isDemoMode() {
    return demo.enabled
  },
}))

vi.mock('imapflow', () => {
  class ImapFlow {
    options: Record<string, unknown>
    mailbox: { uidValidity: bigint; uidNext: number } | null = null

    constructor(options: Record<string, unknown>) {
      this.options = options
      imap.clients.push(this)
    }

    async connect() {
      imap.connects++
      if (imap.connectError) throw imap.connectError
    }

    async logout() {
      imap.logouts++
    }

    async getMailboxLock(mailbox: string) {
      imap.locks.push(mailbox)
      this.mailbox = { uidValidity: imap.uidValidity, uidNext: imap.uidNext }
      return {
        release: () => {
          imap.releases++
        },
      }
    }

    async search(query: unknown, options: unknown) {
      imap.searches.push({ query, options })
      return imap.searchReturn
    }

    async fetchOne(seq: string, query: unknown, options: unknown) {
      imap.fetches.push({ seq, query, options })
      const uid = Number(seq)
      if (imap.missingUids.includes(uid)) return false
      const source = imap.messages.get(uid)
      return source ? { source } : false
    }

    async messageFlagsAdd(range: string, flags: string[], options: unknown) {
      imap.flagCalls.push({ range, flags, options })
      return true
    }
  }

  return { ImapFlow }
})

import type { ConnectorContext } from '@/features/integrations/Lib/types'
import { manifest } from '@/integrations/imap/manifest'
import { connector } from '@/integrations/imap/server'

function resetImap() {
  imap.clients.length = 0
  imap.connects = 0
  imap.logouts = 0
  imap.locks.length = 0
  imap.releases = 0
  imap.uidValidity = BigInt(42)
  imap.uidNext = 101
  imap.searchReturn = []
  imap.messages = new Map()
  imap.missingUids.length = 0
  imap.searches.length = 0
  imap.fetches.length = 0
  imap.flagCalls.length = 0
  imap.connectError = null
}

function rawMail(options: {
  from?: string
  subject?: string
  messageId?: string | null
  text?: string
  headers?: string[]
}) {
  const lines = [
    `From: ${options.from ?? 'Kari Nordmann <Kari@Example.com>'}`,
    'To: workshop@example.com',
    `Subject: ${options.subject ?? 'Re: Invoice 2026-104'}`,
    ...(options.messageId === null
      ? []
      : [`Message-ID: <${options.messageId ?? 'abc@mail.example.com'}>`]),
    ...(options.headers ?? []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    options.text ?? 'Looks good, paying today.',
    '',
  ]
  return Buffer.from(lines.join('\r\n'), 'utf8')
}

function context(
  options: {
    id?: string
    organizationId?: string
    state?: Record<string, unknown>
    settings?: Record<string, unknown>
    credentials?: Record<string, unknown>
  } = {}
) {
  const state = { ...(options.state ?? {}) }
  const ctx: ConnectorContext = {
    connection: {
      id: options.id ?? 'conn_1',
      organizationId: options.organizationId ?? 'org_1',
      connectorId: 'imap',
      settings: {
        mailbox: 'INBOX',
        secure: true,
        rejectUnauthorized: true,
        markRead: false,
        ...(options.settings ?? {}),
      },
      state,
      externalAccountId: null,
    },
    credentials: {
      host: 'mail.example.com',
      port: '993',
      user: 'workshop@example.com',
      pass: 'secret',
      ...(options.credentials ?? {}),
    },
    http: { fetch: vi.fn(), json: vi.fn() },
    links: {} as ConnectorContext['links'],
    log: vi.fn(async () => undefined),
    saveState: vi.fn(async (patch: Record<string, unknown>) => {
      Object.assign(state, patch)
    }),
    timezone: 'Europe/Oslo',
    appUrl: 'http://localhost:3000',
  }
  return { ctx, state }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetImap()
  demo.enabled = false
  isRestoring.mockReturnValue(false)
  rows.length = 0
  customers.length = 0
  store.mockResolvedValue([])
  db.emailMessage.findUnique.mockImplementation(
    async ({ where }: { where: { providerMessageId: string } }) => {
      const row = rows.find((candidate) => candidate.providerMessageId === where.providerMessageId)
      return row ? { id: row.id } : null
    }
  )
  db.emailMessage.findFirst.mockImplementation(
    async ({ where }: { where: { organizationId: string; messageId: string } }) => {
      const row = rows.find(
        (candidate) =>
          candidate.organizationId === where.organizationId &&
          candidate.messageId === where.messageId
      )
      return row ? { id: row.id } : null
    }
  )
  db.emailMessage.findMany.mockImplementation(
    async ({
      where,
    }: {
      where: { organizationId: string; direction: string; messageId: { in: string[] } }
    }) => {
      return rows
        .filter(
          (candidate) =>
            candidate.organizationId === where.organizationId &&
            candidate.direction === where.direction &&
            typeof candidate.messageId === 'string' &&
            where.messageId.in.includes(candidate.messageId)
        )
        .map((candidate) => ({
          messageId: candidate.messageId,
          customerId: candidate.customerId,
          relatedEntityType: candidate.relatedEntityType ?? null,
          relatedEntityId: candidate.relatedEntityId ?? null,
        }))
    }
  )
  db.emailMessage.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> & { providerMessageId: string } }) => {
      if (rows.some((row) => row.providerMessageId === data.providerMessageId)) {
        throw Object.assign(new Error('unique'), { code: 'P2002' })
      }
      const row = {
        ...data,
        id: `em_${rows.length + 1}`,
      } as EmailRow
      rows.push(row)
      return { id: row.id, customerId: data.customerId ?? null }
    }
  )
  db.customer.findFirst.mockImplementation(
    async ({ where }: { where: { organizationId: string; email: { equals: string } } }) => {
      const email = where.email.equals.toLowerCase()
      const customer = customers.find(
        (candidate) =>
          candidate.organizationId === where.organizationId &&
          candidate.email.toLowerCase() === email
      )
      return customer ? { id: customer.id, name: customer.name } : null
    }
  )
})

describe('IMAP manifest', () => {
  it('receives customer mail only and polls on a schedule', () => {
    expect(manifest.id).toBe('imap')
    expect(manifest.selfHostedOnly).toBe(true)
    expect(manifest.capabilities).toEqual(['email.receive'])
    expect(manifest.schedules).toEqual([{ job: 'inbound.poll', everyMinutes: 2 }])
    expect(connector.jobs['inbound.poll']).toBeTypeOf('function')
  })
})

describe('IMAP connection checks', () => {
  it('opens the configured mailbox over TLS and logs out', async () => {
    const { ctx } = context()
    await expect(connector.test(ctx)).resolves.toEqual({ ok: true })
    expect(imap.locks).toEqual(['INBOX'])
    expect(imap.releases).toBe(1)
    expect(imap.logouts).toBe(1)
    expect(imap.clients[0].options).toMatchObject({
      host: 'mail.example.com',
      port: 993,
      secure: true,
      auth: { user: 'workshop@example.com', pass: 'secret' },
      tls: { rejectUnauthorized: true },
    })
  })

  it('names missing fields and a bad port without connecting', async () => {
    const { ctx } = context({ credentials: { host: '', user: '', pass: '' } })
    await expect(connector.test(ctx)).resolves.toMatchObject({ ok: false })
    expect(imap.clients).toHaveLength(0)

    const badPort = context({ credentials: { port: 'not-a-port' } })
    await expect(connector.test(badPort.ctx)).resolves.toEqual({
      ok: false,
      message: 'The IMAP port must be a number.',
    })
    expect(imap.clients).toHaveLength(0)
  })

  it('reports a failed mailbox connection and still closes the client', async () => {
    imap.connectError = new Error('auth failed')
    const { ctx } = context()
    await expect(connector.test(ctx)).resolves.toEqual({
      ok: false,
      message: 'Could not open INBOX on mail.example.com: auth failed',
    })
    expect(imap.logouts).toBe(1)
  })

  it('identifies the mailbox by server, port and user', async () => {
    const { ctx } = context()
    await expect(connector.identify?.(ctx)).resolves.toEqual({
      id: 'mail.example.com:993:workshop@example.com',
      name: 'workshop@example.com (mail.example.com)',
    })
  })
})

describe('IMAP connection baseline', () => {
  it('records the newest message when the connection is made so older mail is never filed', async () => {
    expect(connector.onConnect).toBeTypeOf('function')
    imap.uidValidity = BigInt(42)
    imap.uidNext = 101
    const { ctx, state } = context()

    await connector.onConnect?.(ctx)

    expect(ctx.saveState).toHaveBeenCalledWith({ lastUid: 100, uidValidity: '42' })
    expect(state).toEqual({ lastUid: 100, uidValidity: '42' })
    expect(imap.searches).toHaveLength(0)
    expect(imap.fetches).toHaveLength(0)
    expect(imap.releases).toBe(1)
    expect(imap.logouts).toBe(1)
  })

  it('keeps an existing baseline when reconnecting and resets it when the mailbox is recreated', async () => {
    const existing = context({ state: { lastUid: 50, uidValidity: '42' } })
    await connector.onConnect?.(existing.ctx)
    expect(existing.ctx.saveState).not.toHaveBeenCalled()
    expect(existing.state).toEqual({ lastUid: 50, uidValidity: '42' })

    const recreated = context({ state: { lastUid: 50, uidValidity: '41' } })
    imap.uidValidity = BigInt(42)
    imap.uidNext = 101
    await connector.onConnect?.(recreated.ctx)
    expect(recreated.ctx.saveState).toHaveBeenCalledWith({ lastUid: 100, uidValidity: '42' })
  })
})

describe('IMAP polling', () => {
  it('does nothing in demo mode or while the workshop is being restored', async () => {
    demo.enabled = true
    const demoCtx = context()
    const demoOutcome = await connector.jobs['inbound.poll'](demoCtx.ctx, {})
    expect(demoOutcome?.summary).toContain('demo mode')
    expect(imap.clients).toHaveLength(0)
    expect(demoCtx.ctx.saveState).not.toHaveBeenCalled()

    demo.enabled = false
    isRestoring.mockReturnValue(true)
    const restoreCtx = context()
    const restoreOutcome = await connector.jobs['inbound.poll'](restoreCtx.ctx, {})
    expect(restoreOutcome?.summary).toContain('restored')
    expect(imap.clients).toHaveLength(0)
    expect(isRestoring).toHaveBeenCalledWith('org_1')
  })

  it('baselines on its first poll when no state was saved, and again when UIDVALIDITY changes', async () => {
    const first = context()
    const firstOutcome = await connector.jobs['inbound.poll'](first.ctx, {})
    expect(firstOutcome?.summary).toContain('newest message')
    expect(first.ctx.saveState).toHaveBeenCalledWith({ lastUid: 100, uidValidity: '42' })
    expect(imap.searches).toHaveLength(0)

    resetImap()
    imap.uidValidity = BigInt(77)
    imap.uidNext = 5
    const changed = context({ state: { lastUid: 10, uidValidity: '42' } })
    const changedOutcome = await connector.jobs['inbound.poll'](changed.ctx, {})
    expect(changedOutcome?.summary).toContain('newest message')
    expect(changed.ctx.saveState).toHaveBeenCalledWith({ lastUid: 4, uidValidity: '77' })
    expect(imap.searches).toHaveLength(0)
  })

  it('files a customer reply and an unknown sender with the right notification links', async () => {
    customers.push({
      id: 'cust_1',
      name: 'Kari Nordmann',
      organizationId: 'org_1',
      email: 'kari@example.com',
    })
    imap.searchReturn = [101, 102]
    imap.messages.set(101, rawMail({ messageId: 'abc@mail.example.com' }))
    imap.messages.set(
      102,
      rawMail({ from: 'Someone <new@example.org>', messageId: 'new@mail.example.com' })
    )
    const { ctx, state } = context({ state: { lastUid: 100, uidValidity: '42' } })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('2 filed, 0 skipped')
    expect(imap.searches).toEqual([{ query: { uid: '101:*' }, options: { uid: true } }])
    expect(imap.fetches.map((call) => call.seq)).toEqual(['101', '102'])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      organizationId: 'org_1',
      direction: 'inbound',
      address: 'kari@example.com',
      customerId: 'cust_1',
      messageId: 'abc@mail.example.com',
      status: 'received',
    })
    expect(rows[0].providerMessageId).toMatch(/^imap:conn_1:[a-f0-9]{32}$/)
    expect(rows[1]).toMatchObject({
      organizationId: 'org_1',
      address: 'new@example.org',
      customerId: null,
    })
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        type: 'email_inbound',
        entityUrl: '/messages?channel=email&customerId=cust_1',
      })
    )
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        type: 'email_inbound',
        entityUrl: '/messages?channel=email&contact=new%40example.org',
      })
    )
    expect(ctx.saveState).toHaveBeenNthCalledWith(1, { lastUid: 101, uidValidity: '42' })
    expect(ctx.saveState).toHaveBeenNthCalledWith(2, { lastUid: 102, uidValidity: '42' })
    expect(state).toEqual({ lastUid: 102, uidValidity: '42' })
    expect(imap.flagCalls).toHaveLength(0)
    expect(imap.logouts).toBe(1)
    expect(imap.releases).toBe(1)
  })

  it('does not file the same mail twice, including two copies with the same Message-ID', async () => {
    imap.searchReturn = [101, 102]
    imap.messages.set(101, rawMail({ messageId: 'same@mail.example.com' }))
    imap.messages.set(102, rawMail({ messageId: 'same@mail.example.com' }))
    const { ctx } = context({ state: { lastUid: 100, uidValidity: '42' } })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('1 filed, 1 skipped')
    expect(rows).toHaveLength(1)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(rows[0].providerMessageId).toMatch(/^imap:conn_1:[a-f0-9]{32}$/)
    expect(imap.fetches).toHaveLength(2)
  })

  it('skips a mailed copy of an outbound mail already stored for the workshop', async () => {
    rows.push({
      id: 'em_outbound',
      organizationId: 'org_1',
      direction: 'outbound',
      messageId: 'ours@mail.example.com',
      providerMessageId: 'cloud:ours',
      customerId: 'cust_1',
    })
    imap.searchReturn = [101]
    imap.messages.set(101, rawMail({ messageId: 'ours@mail.example.com' }))
    const { ctx } = context({ state: { lastUid: 100, uidValidity: '42' } })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('0 filed, 1 skipped')
    expect(rows).toHaveLength(1)
    expect(notify).not.toHaveBeenCalled()
    expect(ctx.saveState).toHaveBeenCalledWith({ lastUid: 101, uidValidity: '42' })
  })

  it('drops automated, own-mailbox and ignored-sender mail', async () => {
    imap.searchReturn = [101, 102, 103]
    imap.messages.set(
      101,
      rawMail({ headers: ['Auto-Submitted: auto-replied'], messageId: 'auto@mail.example.com' })
    )
    imap.messages.set(
      102,
      rawMail({ from: 'workshop@example.com', messageId: 'own@mail.example.com' })
    )
    imap.messages.set(
      103,
      rawMail({ from: 'ignored@example.com', messageId: 'ignored@mail.example.com' })
    )
    const { ctx } = context({
      state: { lastUid: 100, uidValidity: '42' },
      settings: { ignoreFrom: 'IGNORED@example.com, other@example.com' },
    })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('0 filed, 3 skipped')
    expect(rows).toHaveLength(0)
    expect(notify).not.toHaveBeenCalled()
    expect(ctx.saveState).toHaveBeenLastCalledWith({ lastUid: 103, uidValidity: '42' })
  })

  it('marks processed mail read only when asked, and leaves unprocessed mail alone', async () => {
    imap.searchReturn = [101, 102]
    imap.messages.set(101, rawMail({ messageId: 'one@mail.example.com' }))
    imap.messages.set(102, rawMail({ messageId: 'two@mail.example.com' }))
    isRestoring.mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(true)
    const { ctx, state } = context({
      state: { lastUid: 100, uidValidity: '42' },
      settings: { markRead: true },
    })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('1 filed; paused while the workshop is restored')
    expect(rows).toHaveLength(1)
    expect(imap.flagCalls).toEqual([{ range: '101', flags: ['\\Seen'], options: { uid: true } }])
    expect(state).toEqual({ lastUid: 101, uidValidity: '42' })
  })

  it('leaves the read flag alone when markRead is off', async () => {
    imap.searchReturn = [101]
    imap.messages.set(101, rawMail({ messageId: 'one@mail.example.com' }))
    const { ctx } = context({ state: { lastUid: 100, uidValidity: '42' } })

    await connector.jobs['inbound.poll'](ctx, {})

    expect(imap.flagCalls).toHaveLength(0)
  })

  it('advances past a message expunged between search and fetch', async () => {
    imap.searchReturn = [101, 102]
    imap.missingUids.push(101)
    imap.messages.set(102, rawMail({ messageId: 'two@mail.example.com' }))
    const { ctx, state } = context({ state: { lastUid: 100, uidValidity: '42' } })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('1 filed, 1 skipped')
    expect(rows).toHaveLength(1)
    expect(ctx.saveState).toHaveBeenNthCalledWith(1, { lastUid: 101, uidValidity: '42' })
    expect(state).toEqual({ lastUid: 102, uidValidity: '42' })
  })

  it('files at most one batch and asks for a short rerun when more mail remains', async () => {
    const uids = Array.from({ length: 30 }, (_, index) => 101 + index)
    imap.searchReturn = uids
    for (const uid of uids) {
      imap.messages.set(uid, rawMail({ messageId: `mail-${uid}@example.com` }))
    }
    const { ctx, state } = context({ state: { lastUid: 100, uidValidity: '42' } })

    const outcome = await connector.jobs['inbound.poll'](ctx, {})

    expect(outcome?.summary).toBe('25 filed, 0 skipped')
    expect(outcome?.rescheduleInSeconds).toBe(5)
    expect(imap.fetches).toHaveLength(25)
    expect(rows).toHaveLength(25)
    expect(state).toEqual({ lastUid: 125, uidValidity: '42' })
  })

  it('keeps each workshop to its own connection and only matches its own customers', async () => {
    customers.push({
      id: 'cust_other',
      name: 'Other workshop customer',
      organizationId: 'org_2',
      email: 'kari@example.com',
    })
    imap.searchReturn = [101]
    imap.messages.set(101, rawMail({ messageId: 'cross@mail.example.com' }))
    const { ctx } = context({
      id: 'conn_1',
      organizationId: 'org_1',
      state: { lastUid: 100, uidValidity: '42' },
    })

    await connector.jobs['inbound.poll'](ctx, {})

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      organizationId: 'org_1',
      customerId: null,
      providerMessageId: expect.stringMatching(/^imap:conn_1:/),
    })
    expect(db.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org_1',
          email: { equals: 'kari@example.com', mode: 'insensitive' },
        },
      })
    )
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        entityUrl: '/messages?channel=email&contact=kari%40example.com',
      })
    )
  })
})
