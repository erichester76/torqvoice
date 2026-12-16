import { interpolateSmsTemplate } from '@/lib/sms-templates'

/**
 * Tokens a job already substitutes into the eight system texts.
 *
 * Opt-in and HELP wording is not in this list. Those stay translated
 * strings, so a workshop cannot save compliance copy as an empty template.
 */
export const SMS_TEMPLATE_TOKENS = [
  'amount',
  'company_name',
  'current_user',
  'customer_name',
  'invoice_number',
  'share_link',
  'vehicle',
] as const

export type SmsTemplateToken = (typeof SMS_TEMPLATE_TOKENS)[number]

/** What the send dialog already counts a text as able to hold. */
export const SMS_TEMPLATE_BODY_MAX = 1600
export const SMS_TEMPLATE_NAME_MAX = 80

const ALLOWED = new Set<string>(SMS_TEMPLATE_TOKENS)

export type UserSmsTemplateErrorCode =
  | 'empty_name'
  | 'empty_body'
  | 'name_too_long'
  | 'body_too_long'
  | 'unknown_placeholder'

export function parseUserSmsTemplate(input: {
  name: unknown
  body: unknown
}):
  | { ok: true; value: { name: string; body: string } }
  | { ok: false; error: UserSmsTemplateErrorCode; token?: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const body = typeof input.body === 'string' ? input.body.trim() : ''

  if (!name) return { ok: false, error: 'empty_name' }
  if (name.length > SMS_TEMPLATE_NAME_MAX) return { ok: false, error: 'name_too_long' }
  if (!body) return { ok: false, error: 'empty_body' }
  if (body.length > SMS_TEMPLATE_BODY_MAX) return { ok: false, error: 'body_too_long' }

  for (const token of tokensIn(body)) {
    if (!ALLOWED.has(token)) return { ok: false, error: 'unknown_placeholder', token }
  }

  // A brace that is not one of those tokens would be sent as written.
  let rest = body
  for (const token of SMS_TEMPLATE_TOKENS) rest = rest.replaceAll(`{${token}}`, '')
  if (rest.includes('{') || rest.includes('}')) {
    const loose = rest.match(/\{([^}]*)/)
    return { ok: false, error: 'unknown_placeholder', token: loose?.[1] || '{' }
  }

  return { ok: true, value: { name, body } }
}

function tokensIn(body: string): string[] {
  return [...body.matchAll(/\{(\w+)\}/g)].map((match) => match[1])
}

function definedVariables(
  variables: Partial<Record<string, string | null | undefined>>
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(variables)) {
    if (typeof value === 'string' && value.trim()) out[key] = value
  }
  return out
}

/** Every `{token}` in the message has a value this screen can put there. */
export function smsTemplateReady(
  body: string,
  variables: Partial<Record<string, string | null | undefined>>
): boolean {
  const known = definedVariables(variables)
  return tokensIn(body).every((token) => token in known)
}

export function sortUserSmsTemplates<T extends { name: string }>(templates: readonly T[]): T[] {
  return [...templates].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  )
}

export interface SmsMenuEntry {
  id: string
  /** The name in the menu. A system text has none, so this is the message. */
  label: string
  /** What is inserted, with every token filled. */
  body: string
}

/**
 * User templates by name, then the system texts this screen can fill.
 * A template with a token the screen does not know is left out, so the
 * box never receives a raw `{placeholder}`.
 */
export function smsMenuEntries(input: {
  userTemplates: { id: string; name: string; body: string }[]
  systemTemplates: Record<string, string>
  variables: Partial<Record<string, string | null | undefined>>
}): SmsMenuEntry[] {
  const variables = definedVariables(input.variables)
  const user = sortUserSmsTemplates(input.userTemplates)
    .filter((template) => smsTemplateReady(template.body, variables))
    .map((template) => ({
      id: template.id,
      label: template.name,
      body: interpolateSmsTemplate(template.body, variables),
    }))

  const system = Object.entries(input.systemTemplates)
    .filter((entry): entry is [string, string] => {
      const body = entry[1]
      return typeof body === 'string' && !!body.trim() && smsTemplateReady(body, variables)
    })
    .map(([key, body]) => {
      const filled = interpolateSmsTemplate(body, variables)
      return { id: key, label: filled, body: filled }
    })

  return [...user, ...system]
}

/** Puts `insertion` where the caret was, replacing a selection when there is one. */
export function insertTextAtCursor(
  current: string,
  insertion: string,
  selectionStart: number,
  selectionEnd: number
): { value: string; cursor: number } {
  const start = clamp(selectionStart, 0, current.length)
  const end = clamp(selectionEnd, start, current.length)
  const value = current.slice(0, start) + insertion + current.slice(end)
  return { value, cursor: start + insertion.length }
}

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min
  return Math.min(max, Math.max(min, value))
}
