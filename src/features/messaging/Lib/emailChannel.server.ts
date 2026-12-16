import 'server-only'

import { canEmailCustomers } from '@/features/email/Lib/emailAllowance'
import { getManifest } from '@/integrations/registry'
import { db } from '@/lib/db'
import { usesPlatformMail } from '@/lib/email'
import { replyMailEnabled } from '@/lib/reply-mail'

/**
 * Whether the inbox has an email channel for this workshop.
 *
 * - `active`: either an inbound mailbox is connected (IMAP, or any connector
 *   with `email.receive` that is switched on), so replies are filed here
 *   whatever the workshop sends with; or the cloud instance with the
 *   workshop sending through the platform's address, so replies come back to
 *   the inbox.
 * - `ownVendor`: the cloud instance, but the workshop connected its own mail
 *   vendor and has not connected an inbound mailbox. Its mail leaves from its
 *   own address and replies go there; the inbox shows the channel disabled
 *   with that reason, and any history.
 * - `off`: neither. The channel is nowhere to be seen.
 */
export type EmailChannelState = 'active' | 'ownVendor' | 'off'

async function inboundMailboxConnected(organizationId: string): Promise<boolean> {
  const connections = await db.integrationConnection.findMany({
    where: { organizationId, status: 'active' },
    select: { connectorId: true },
  })
  return connections.some((connection) =>
    Boolean(getManifest(connection.connectorId)?.capabilities.includes('email.receive'))
  )
}

export async function emailChannelState(organizationId: string): Promise<EmailChannelState> {
  if (await inboundMailboxConnected(organizationId)) return 'active'
  if (!replyMailEnabled()) return 'off'
  if (!(await usesPlatformMail(organizationId))) return 'ownVendor'
  return (await canEmailCustomers(organizationId)) ? 'active' : 'off'
}
