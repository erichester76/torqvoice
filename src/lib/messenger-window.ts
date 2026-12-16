/**
 * Meta's 24-hour standard messaging window on Messenger.
 *
 * A workshop may reply freely for 24 hours after the customer's last message.
 * The clock starts with that inbound message and never resets because the
 * workshop wrote first: after the window closes, the customer has to write
 * again before another reply can go out.
 */

export const MESSENGER_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000

export type MessengerReplyWindow =
  | {
      open: true
      reason: 'open'
      remainingMs: number
      expiresAt: Date
    }
  | {
      open: false
      reason: 'none'
      remainingMs: 0
      expiresAt: null
    }
  | {
      open: false
      reason: 'expired'
      remainingMs: 0
      expiresAt: Date
    }

export function messengerReplyWindow(
  lastInboundAt: Date | string | null | undefined,
  now: Date = new Date()
): MessengerReplyWindow {
  const last = lastInboundAt ? new Date(lastInboundAt) : null
  if (!last || Number.isNaN(last.getTime())) {
    return { open: false, reason: 'none', remainingMs: 0, expiresAt: null }
  }

  const expiresAt = new Date(last.getTime() + MESSENGER_REPLY_WINDOW_MS)
  const remainingMs = expiresAt.getTime() - now.getTime()
  if (remainingMs <= 0) {
    return { open: false, reason: 'expired', remainingMs: 0, expiresAt }
  }

  return { open: true, reason: 'open', remainingMs, expiresAt }
}

/** Hours and minutes left, with a partial minute shown as a whole minute. */
export function messengerRemainingParts(remainingMs: number): {
  hours: number
  minutes: number
} {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return { hours: 0, minutes: 0 }
  const totalMinutes = Math.ceil(remainingMs / 60_000)
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 }
}
