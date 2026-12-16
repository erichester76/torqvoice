import { z } from 'zod'
import {
  ADDRESS_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  SHORT_TEXT_MAX_LENGTH,
} from '@/lib/input-limits'

import { normalizeMessengerPsid } from '@/lib/messenger-address'
import { isPhoneNumber } from '../Lib/phoneNumber'

export const createCustomerSchema = z.object({
  customerNumber: z.string().max(20).optional(),
  name: z.string().min(1, 'Name is required').max(NAME_MAX_LENGTH),
  email: z.string().max(EMAIL_MAX_LENGTH).email('Invalid email').optional().or(z.literal('')),
  // Digits and the marks a number is written with; anything else was not a
  // phone number. Said under the field as `phone` (src/lib/field-errors.ts).
  phone: z
    .string()
    .max(SHORT_TEXT_MAX_LENGTH)
    .refine(isPhoneNumber, {
      message: 'Enter a phone number: digits, spaces and + - ( ) .',
      params: { fieldIssue: 'phone' },
    })
    .optional(),
  /**
   * Facebook page-scoped id for Messenger via Twilio. A pasted `messenger:`
   * address is stored as the id alone. Empty clears it. Not a phone number.
   */
  messengerPsid: z
    .string()
    .max(SHORT_TEXT_MAX_LENGTH)
    .refine((value) => value.trim() === '' || normalizeMessengerPsid(value) !== null, {
      message: 'Enter the Messenger id, or messenger: and the id.',
    })
    .transform((value) => {
      const trimmed = value.trim()
      if (!trimmed) return ''
      return normalizeMessengerPsid(trimmed) ?? ''
    })
    .optional(),
  address: z.string().max(ADDRESS_MAX_LENGTH).optional(),
  company: z.string().max(NAME_MAX_LENGTH).optional(),
  taxId: z.string().max(SHORT_TEXT_MAX_LENGTH).optional(),
  /** ISO 3166-1 alpha-2, '' to clear: an e-invoice names the buyer's country. */
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/)
    .optional(),
  taxExempt: z.boolean().optional(),
  reminderOptOut: z.boolean().optional(),
  /** Invoices wait for a reference / PO. Kept only by a workshop that uses the field. */
  poRequired: z.boolean().optional(),
  notes: z.string().max(NOTES_MAX_LENGTH).optional(),
  /** An invoice design for this customer's invoices; null follows the default. */
  invoiceDesignId: z.string().nullable().optional(),
  /**
   * The workshop's own fields, as the full form shows them, by field id.
   * Checked and written with the record, all or nothing. Left out by a form
   * that does not show them, and then not looked at.
   */
  customFields: z.record(z.string(), z.string()).optional(),
})

export const updateCustomerSchema = createCustomerSchema.partial().extend({
  id: z.string(),
})

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>
