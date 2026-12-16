// @vitest-environment node
/**
 * When the Messages inbox shows an email channel. A self-hosted workshop has
 * no platform reply address, so an active mailbox connection is what turns
 * the channel on; on the cloud the existing platform-mail rules still apply
 * until one is connected.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { db, replyMailEnabled, usesPlatformMail, canEmailCustomers } = vi.hoisted(() => ({
  db: { integrationConnection: { findMany: vi.fn() } },
  replyMailEnabled: vi.fn(),
  usesPlatformMail: vi.fn(),
  canEmailCustomers: vi.fn(),
}))

vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/lib/reply-mail', () => ({ replyMailEnabled }))
vi.mock('@/lib/email', () => ({ usesPlatformMail }))
vi.mock('@/features/email/Lib/emailAllowance', () => ({ canEmailCustomers }))

import { emailChannelState } from '@/features/messaging/Lib/emailChannel.server'

beforeEach(() => {
  vi.clearAllMocks()
  db.integrationConnection.findMany.mockResolvedValue([])
  replyMailEnabled.mockReturnValue(false)
  usesPlatformMail.mockResolvedValue(true)
  canEmailCustomers.mockResolvedValue(true)
})

describe('emailChannelState', () => {
  it('is active when a connector that receives email is connected, even without platform reply mail', async () => {
    db.integrationConnection.findMany.mockResolvedValue([{ connectorId: 'imap' }])
    replyMailEnabled.mockReturnValue(true)
    usesPlatformMail.mockResolvedValue(false)

    await expect(emailChannelState('org_1')).resolves.toBe('active')
    expect(db.integrationConnection.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org_1', status: 'active' },
      select: { connectorId: true },
    })
    // The inbound connection is enough on its own; the cloud checks are not needed.
    expect(usesPlatformMail).not.toHaveBeenCalled()
    expect(canEmailCustomers).not.toHaveBeenCalled()

    replyMailEnabled.mockReturnValue(false)
    await expect(emailChannelState('org_1')).resolves.toBe('active')
  })

  it('stays off on a self-hosted install when no mailbox is connected or the connections are only outbound', async () => {
    await expect(emailChannelState('org_1')).resolves.toBe('off')
    expect(usesPlatformMail).not.toHaveBeenCalled()

    db.integrationConnection.findMany.mockResolvedValue([{ connectorId: 'smtp' }])
    await expect(emailChannelState('org_1')).resolves.toBe('off')
    expect(usesPlatformMail).not.toHaveBeenCalled()
  })

  it('shows ownVendor on the cloud when the workshop sends with its own vendor and has no mailbox', async () => {
    replyMailEnabled.mockReturnValue(true)
    usesPlatformMail.mockResolvedValue(false)

    await expect(emailChannelState('org_1')).resolves.toBe('ownVendor')
    expect(canEmailCustomers).not.toHaveBeenCalled()
  })

  it('keeps the cloud platform-mail rules when no mailbox is connected', async () => {
    replyMailEnabled.mockReturnValue(true)
    usesPlatformMail.mockResolvedValue(true)
    canEmailCustomers.mockResolvedValue(true)
    await expect(emailChannelState('org_1')).resolves.toBe('active')

    canEmailCustomers.mockResolvedValue(false)
    await expect(emailChannelState('org_1')).resolves.toBe('off')

    replyMailEnabled.mockReturnValue(false)
    await expect(emailChannelState('org_1')).resolves.toBe('off')
  })
})
