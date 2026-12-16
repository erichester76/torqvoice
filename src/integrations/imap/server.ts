import { createHash } from 'node:crypto'
import { ImapFlow } from 'imapflow'
import { type ParsedMail, simpleParser } from 'mailparser'
import { isRestoring } from '@/lib/backup/freeze'
import { isDemoMode } from '@/lib/demo'
import { normalizeMessageId } from '@/lib/reply-mail'
import { MAX_MAIL_BYTES } from '@/features/messaging/Lib/inboundMail'
import { fileInboundMail } from '@/features/messaging/Lib/inboundMail.server'
import type {
  ConnectorContext,
  ConnectorServer,
  JobOutcome,
} from '@/features/integrations/Lib/types'
import { manifest } from './manifest'

/**
 * Customer replies from a mailbox on the workshop's own mail server.
 *
 * IMAP is the one transport every mail server speaks, Stalwart included. The
 * connection polls the chosen mailbox every couple of minutes, files each
 * message that arrived since the last poll through the same inbound pipeline
 * as the cloud reply address, and remembers the last UID it saw so a restart
 * does not file anything twice. What was already in the mailbox when the
 * connection was made is left alone: only mail arriving afterwards is filed.
 */

/** How many messages one run files before asking to be run again shortly. */
const FETCH_BATCH = 25

interface ImapConfig {
  host: string
  port: number
  user: string
  pass: string
  mailbox: string
  secure: boolean
  rejectUnauthorized: boolean
  markRead: boolean
  ignoreFrom: string[]
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() || fallback : fallback
}

function addresses(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return value
    .split(/[,;\s]+/)
    .map((part) => part.replace(/^<|>$/g, '').trim().toLowerCase())
    .filter((part) => part.includes('@'))
}

function configOf(ctx: ConnectorContext): ImapConfig {
  const credentials = ctx.credentials as Record<string, unknown>
  const settings = ctx.connection.settings
  const port = Number(text(credentials.port, '993'))
  return {
    host: text(credentials.host),
    port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 993,
    user: text(credentials.user),
    pass: typeof credentials.pass === 'string' ? credentials.pass : '',
    mailbox: text(settings.mailbox, 'INBOX'),
    secure: settings.secure !== false,
    rejectUnauthorized: settings.rejectUnauthorized !== false,
    markRead: settings.markRead === true,
    ignoreFrom: addresses(settings.ignoreFrom),
  }
}

function openClient(cfg: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
    tls: { rejectUnauthorized: cfg.rejectUnauthorized },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  })
}

async function closeQuietly(client: ImapFlow): Promise<void> {
  try {
    await client.logout()
  } catch {
    // The connection is already gone; nothing left to close.
  }
}

/** A mail from the workshop itself, which is not a customer conversation. */
function ownSenderReason(address: string, cfg: ImapConfig): string | null {
  const lower = address.toLowerCase()
  if (lower === cfg.user.toLowerCase()) return "sent from the workshop's own mailbox"
  if (cfg.ignoreFrom.includes(lower)) return 'sent from an ignored address'
  return null
}

/** The id stored for this mail: stable across refetches when it has a Message-ID. */
function providerMessageId(
  connectionId: string,
  messageId: string | null,
  uidValidity: string,
  uid: number
): string {
  if (!messageId) return `imap:${connectionId}:uid:${uidValidity}:${uid}`
  const hashed = createHash('sha256').update(messageId).digest('hex').slice(0, 32)
  return `imap:${connectionId}:${hashed}`
}

/**
 * The starting state for a mailbox we have not seen before, or one whose
 * UIDVALIDITY changed (its UIDs started over). Returns null when the saved
 * state still names this mailbox incarnation.
 */
function baselineFor(
  box: { uidValidity: bigint; uidNext: number },
  state: Record<string, unknown>
): { lastUid: number; uidValidity: string } | null {
  const uidValidity = box.uidValidity.toString()
  const savedValidity = typeof state.uidValidity === 'string' ? state.uidValidity : null
  const savedUid = typeof state.lastUid === 'number' ? state.lastUid : null
  if (savedValidity === uidValidity && savedUid !== null) return null
  return { lastUid: Math.max(0, box.uidNext - 1), uidValidity }
}

/**
 * Marks the mailbox's current newest message as the starting point when the
 * connection is made, so mail that arrives before the first scheduled poll
 * (and anything already in the mailbox) is not filed.
 */
async function onConnect(ctx: ConnectorContext): Promise<void> {
  const cfg = configOf(ctx)
  if (!cfg.host || !cfg.user) throw new Error('IMAP settings are incomplete')

  const client = openClient(cfg)
  try {
    await client.connect()
    const lock = await client.getMailboxLock(cfg.mailbox)
    try {
      const box = client.mailbox
      if (!box) throw new Error(`Mailbox ${cfg.mailbox} could not be opened`)
      const baseline = baselineFor(box, ctx.connection.state)
      if (baseline) await ctx.saveState(baseline)
    } finally {
      lock.release()
    }
  } finally {
    await closeQuietly(client)
  }
}

async function verify(ctx: ConnectorContext): Promise<{ ok: boolean; message?: string }> {
  const credentials = ctx.credentials as Record<string, unknown>
  const missing = ['host', 'user', 'pass'].filter((key) => !text(credentials[key]))
  if (missing.length > 0) return { ok: false, message: `IMAP needs ${missing.join(', ')}.` }
  const cfg = configOf(ctx)
  const rawPort = Number(text(credentials.port, '993'))
  if (!Number.isInteger(rawPort) || rawPort <= 0 || rawPort > 65535) {
    return { ok: false, message: 'The IMAP port must be a number.' }
  }

  const client = openClient(cfg)
  try {
    await client.connect()
    const lock = await client.getMailboxLock(cfg.mailbox)
    lock.release()
    await closeQuietly(client)
    return { ok: true }
  } catch (err) {
    await closeQuietly(client)
    return {
      ok: false,
      message: `Could not open ${cfg.mailbox} on ${cfg.host}: ${(err as Error).message}`,
    }
  }
}

async function pollInbound(ctx: ConnectorContext): Promise<JobOutcome> {
  if (isDemoMode) return { summary: 'demo mode: mailbox not checked' }
  const organizationId = ctx.connection.organizationId
  if (isRestoring(organizationId)) return { summary: 'workshop is being restored; skipped' }

  const cfg = configOf(ctx)
  if (!cfg.host || !cfg.user) throw new Error('IMAP settings are incomplete')

  const client = openClient(cfg)
  try {
    await client.connect()
    const lock = await client.getMailboxLock(cfg.mailbox)
    try {
      const box = client.mailbox
      if (!box) throw new Error(`Mailbox ${cfg.mailbox} could not be opened`)
      const baseline = baselineFor(box, ctx.connection.state)
      // First run (or a recreated mailbox): start from the newest message so
      // the workshop's existing mail is not filed into customer threads.
      if (baseline) {
        await ctx.saveState(baseline)
        return { summary: 'started watching the mailbox from its newest message' }
      }
      const uidValidity = box.uidValidity.toString()
      let lastUid =
        typeof ctx.connection.state.lastUid === 'number' ? ctx.connection.state.lastUid : 0
      const found = await client.search({ uid: `${lastUid + 1}:*` }, { uid: true })
      // `n:*` always includes the highest UID, even when it is below n.
      const uids = (Array.isArray(found) ? found : [])
        .filter((uid) => uid > lastUid)
        .sort((a, b) => a - b)
      if (uids.length === 0) return { summary: 'no new mail' }

      let filed = 0
      let skipped = 0
      for (const uid of uids.slice(0, FETCH_BATCH)) {
        const message = await client.fetchOne(String(uid), { source: true }, { uid: true })
        if (!message) {
          // Expunged between the search and the fetch.
          skipped++
          lastUid = uid
          await ctx.saveState({ lastUid, uidValidity })
          continue
        }

        let parsed: ParsedMail | null = null
        const source = message.source
        if (source && source.length <= MAX_MAIL_BYTES) parsed = await simpleParser(source)

        const outcome = await fileInboundMail({
          organizationId,
          providerMessageId: providerMessageId(
            ctx.connection.id,
            normalizeMessageId(parsed?.messageId),
            uidValidity,
            uid
          ),
          parsed,
          ownSenderReason: (address) => ownSenderReason(address, cfg),
          dedupeByMessageId: true,
        })

        if (outcome.outcome === 'retry') {
          // A restore started mid-run; leave this UID and the rest for later.
          return { summary: `${filed} filed; paused while the workshop is restored` }
        }
        if (outcome.outcome === 'filed') filed++
        else skipped++

        if (cfg.markRead) {
          await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => false)
        }
        lastUid = uid
        await ctx.saveState({ lastUid, uidValidity })
      }

      const more = uids.length > FETCH_BATCH
      return {
        summary: `${filed} filed, ${skipped} skipped`,
        ...(more ? { rescheduleInSeconds: 5 } : {}),
      }
    } finally {
      lock.release()
    }
  } finally {
    await closeQuietly(client)
  }
}

export const connector: ConnectorServer = {
  manifest,
  test: verify,
  identify: async (ctx) => {
    const cfg = configOf(ctx)
    return { id: `${cfg.host}:${cfg.port}:${cfg.user}`, name: `${cfg.user} (${cfg.host})` }
  },
  onConnect,
  jobs: {
    'inbound.poll': pollInbound,
  },
}
