/**
 * Twilio's address for Facebook Messenger.
 *
 * A sender or a Page is `messenger:` plus an id, the same shape WhatsApp uses
 * for `whatsapp:+1…`. The id is the page-scoped user id or the Facebook Page
 * id. It is not a phone number: stripping it to digits can match a different
 * customer.
 *
 * https://www.twilio.com/docs/messaging/channels
 * https://www.twilio.com/docs/messaging/tutorials/send-message-with-facebook-messenger
 */

const PREFIX = 'messenger:'

/** Opaque id Twilio puts after `messenger:`. Digits in practice; the docs' example is alphanumeric. */
const ID_PATTERN = /^[A-Za-z0-9._-]{1,200}$/

export function isMessengerAddress(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().toLowerCase().startsWith(PREFIX)
}

/**
 * The page-scoped id, without the channel prefix.
 *
 * Accepts `messenger:<id>` or the bare id a workshop pastes from the thread.
 * Returns null for a phone number or anything that is not a single token.
 */
export function normalizeMessengerPsid(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const id = trimmed.toLowerCase().startsWith(PREFIX)
    ? trimmed.slice(PREFIX.length).trim()
    : trimmed
  if (!ID_PATTERN.test(id)) return null
  return id
}

/** `messenger:<id>`, the From or To Twilio expects. Null when the id is not one. */
export function messengerAddress(idOrAddress: string | null | undefined): string | null {
  const id = normalizeMessengerPsid(idOrAddress)
  if (!id) return null
  return `${PREFIX}${id}`
}

/** What "Add as customer" should prefill. A Messenger address is not a phone. */
export function unknownSenderDefaults(contact: string): { phone?: string; messengerPsid?: string } {
  const id = isMessengerAddress(contact) ? normalizeMessengerPsid(contact) : null
  if (id) return { messengerPsid: id }
  return { phone: contact }
}

/**
 * The name shown on a thread. A raw `messenger:` address is the routing key,
 * not something to read as a phone number.
 */
export function messengerListName(name: string, contact: string, label: string): string {
  if (
    isMessengerAddress(name) ||
    (isMessengerAddress(contact) && (!name.trim() || name === contact))
  ) {
    return label
  }
  return name
}

/** Prisma filter: messages whose from or to is a Messenger address. */
export function messengerMessageFilter(include: boolean) {
  const match = {
    OR: [{ fromNumber: { startsWith: PREFIX } }, { toNumber: { startsWith: PREFIX } }],
  }
  return include ? match : { NOT: match }
}
