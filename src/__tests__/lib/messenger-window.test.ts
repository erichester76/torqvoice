/**
 * @vitest-environment node
 *
 * Meta only allows a business to reply on Messenger for 24 hours after the
 * customer's last message. The window is measured from that inbound message,
 * never from our own reply.
 */
import { describe, expect, it } from 'vitest'
import {
  MESSENGER_REPLY_WINDOW_MS,
  messengerRemainingParts,
  messengerReplyWindow,
} from '@/lib/messenger-window'

const NOW = new Date('2026-12-16T12:00:00.000Z')

describe('Messenger 24-hour reply window', () => {
  it('is open for 24 hours after the customer last wrote', () => {
    const last = new Date(NOW.getTime() - 2 * 60 * 60 * 1000)

    const state = messengerReplyWindow(last, NOW)

    expect(state).toMatchObject({
      open: true,
      reason: 'open',
      remainingMs: 22 * 60 * 60 * 1000,
    })
    expect(state.expiresAt?.toISOString()).toBe('2026-12-17T10:00:00.000Z')
  })

  it('closes at exactly 24 hours after the customer last wrote', () => {
    const last = new Date(NOW.getTime() - MESSENGER_REPLY_WINDOW_MS)

    const state = messengerReplyWindow(last, NOW)

    expect(state.open).toBe(false)
    expect(state.reason).toBe('expired')
    expect(state.remainingMs).toBe(0)
  })

  it('is closed when the customer has never written on Messenger', () => {
    expect(messengerReplyWindow(null, NOW)).toMatchObject({
      open: false,
      reason: 'none',
      remainingMs: 0,
      expiresAt: null,
    })
  })

  it('accepts the timestamp as an ISO string too', () => {
    const last = new Date(NOW.getTime() - 60 * 60 * 1000)

    expect(messengerReplyWindow(last.toISOString(), NOW)).toMatchObject({
      open: true,
      reason: 'open',
      remainingMs: 23 * 60 * 60 * 1000,
    })
  })

  it('splits the remaining time into hours and rounded-up minutes', () => {
    expect(messengerRemainingParts((5 * 60 + 12) * 60 * 1000)).toEqual({ hours: 5, minutes: 12 })
    expect(messengerRemainingParts(30 * 1000)).toEqual({ hours: 0, minutes: 1 })
    expect(messengerRemainingParts(0)).toEqual({ hours: 0, minutes: 0 })
  })
})
