import 'server-only'

import { db } from '@/lib/db'
import {
  getOrgFromAddress,
  platformFromAddressAs,
  type SendMailOptions,
  usesPlatformMail,
} from '@/lib/email'
import { normalizeEmailAddress } from '@/lib/email-address'
import { newMailMessageId, replyMailAddress, replyMailDomain } from '@/lib/reply-mail'
import { ensureReplyMailToken } from '@/lib/reply-mail.server'
import { emailChannelState } from './emailChannel.server'

/**
 * What a customer mail needs so that the answer comes back to the inbox.
 *
 * On the cloud instance, a workshop sending through the platform's address
 * gets three things on every customer mail: the workshop's own name as the
 * sender's name, a Reply-To of `reply-<token>@<reply domain>`, and a
 * Message-ID of ours. The mail is then recorded, so a reply has something to
 * answer and the thread shows what was sent.
 *
 * A workshop that sends through its own mail server (a self-hosted install)
 * has no reply address to hand out, but when an inbound mailbox is connected
 * (IMAP) its replies are filed here, so the sent mail is still recorded with
 * a Message-ID of ours for the thread to show. Everywhere else (no inbox
 * connected at all) this does nothing: the mail goes out as it always has and
 * replies reach the workshop's own mailbox.
 */

export interface CustomerThread {
  customerId?: string | null
  /**
   * `message` for something written to the customer in the inbox, which
   * lists the thread; `document` for an invoice, a quote, a reminder or any
   * other mail the app composes, kept for context and listed only once the
   * customer answers.
   */
  kind: 'message' | 'document'
  relatedEntityType?: string | null
  relatedEntityId?: string | null
  /** The customer's Message-ID when this is a reply to their mail. */
  inReplyTo?: string | null
  references?: string[]
}

export interface PreparedCustomerMail {
  headers: Pick<SendMailOptions, 'from' | 'replyTo' | 'messageId' | 'inReplyTo' | 'references'>
  /** Files the mail as sent, or as failed with why. Returns the row's id. */
  record(outcome: {
    status: 'sent' | 'failed'
    subject: string
    body: string
    errorMessage?: string | null
  }): Promise<string>
}

export async function prepareCustomerMail(
  organizationId: string,
  to: string,
  thread: CustomerThread
): Promise<PreparedCustomerMail | null> {
  const domain = replyMailDomain()
  if (domain && (await usesPlatformMail(organizationId))) {
    return preparePlatformMail(organizationId, domain, to, thread)
  }
  return prepareOwnMail(organizationId, to, thread)
}

/**
 * The cloud reply-address path: the customer answers the platform's address
 * and the webhook files it, so the mail carries the workshop's name, the
 * reply address and our Message-ID.
 */
async function preparePlatformMail(
  organizationId: string,
  domain: string,
  to: string,
  thread: CustomerThread
): Promise<PreparedCustomerMail | null> {
  const organization = await db.organization.findUnique({
    where: { id: organizationId },
    select: { name: true },
  })
  if (!organization) return null

  const [token, from] = await Promise.all([
    ensureReplyMailToken(organizationId),
    platformFromAddressAs(organization.name),
  ])
  const messageId = newMailMessageId(domain)
  const address = normalizeEmailAddress(to) ?? to.trim().toLowerCase()

  return {
    headers: {
      from,
      replyTo: replyMailAddress(token, domain),
      messageId,
      inReplyTo: thread.inReplyTo ?? undefined,
      // Our id goes in References as well as Message-ID. Amazon SES, which
      // the platform sends through, replaces Message-ID with one of its own
      // on the wire but leaves References alone, and a reply carries every
      // reference back; so this is how a reply is matched to the mail it
      // answers whatever the provider did to the Message-ID.
      references: [...(thread.references ?? []), messageId],
    },
    async record(outcome) {
      const row = await db.emailMessage.create({
        data: {
          direction: 'outbound',
          kind: thread.kind,
          address,
          subject: outcome.subject.slice(0, 998),
          body: outcome.body,
          messageId,
          inReplyTo: thread.inReplyTo ?? null,
          status: outcome.status,
          errorMessage: outcome.errorMessage?.slice(0, 500) ?? null,
          relatedEntityType: thread.relatedEntityType ?? null,
          relatedEntityId: thread.relatedEntityId ?? null,
          organizationId,
          customerId: thread.customerId ?? null,
        },
        select: { id: true },
      })
      return row.id
    },
  }
}

/**
 * A workshop sending through its own mail server: no reply address to point
 * at, but an inbound mailbox that will file the answers, so the sent mail is
 * recorded in the customer's thread. Without a connected inbox there is no
 * thread to show it in, and nothing is recorded.
 */
async function prepareOwnMail(
  organizationId: string,
  to: string,
  thread: CustomerThread
): Promise<PreparedCustomerMail | null> {
  const state = await emailChannelState(organizationId)
  if (state !== 'active') return null

  const from = await getOrgFromAddress(organizationId)
  const messageId = ownMessageId(from)
  const references = [...(thread.references ?? []), ...(messageId ? [messageId] : [])]
  const address = normalizeEmailAddress(to) ?? to.trim().toLowerCase()

  return {
    headers: {
      from,
      messageId,
      inReplyTo: thread.inReplyTo ?? undefined,
      references: references.length > 0 ? references : undefined,
    },
    async record(outcome) {
      const row = await db.emailMessage.create({
        data: {
          direction: 'outbound',
          kind: thread.kind,
          address,
          subject: outcome.subject.slice(0, 998),
          body: outcome.body,
          messageId: messageId ?? null,
          inReplyTo: thread.inReplyTo ?? null,
          status: outcome.status,
          errorMessage: outcome.errorMessage?.slice(0, 500) ?? null,
          relatedEntityType: thread.relatedEntityType ?? null,
          relatedEntityId: thread.relatedEntityId ?? null,
          organizationId,
          customerId: thread.customerId ?? null,
        },
        select: { id: true },
      })
      return row.id
    },
  }
}

/**
 * A Message-ID of ours on the workshop's own sending domain, or undefined when
 * the from address has no usable domain. A reply's In-Reply-To then names an
 * id we stored; without one the customer's address still matches them.
 */
function ownMessageId(from: string): string | undefined {
  const address = normalizeEmailAddress(from)
  const at = address?.lastIndexOf('@') ?? -1
  const domain = at >= 0 ? address?.slice(at + 1) : undefined
  if (!domain || !domain.includes('.')) return undefined
  return newMailMessageId(domain)
}
