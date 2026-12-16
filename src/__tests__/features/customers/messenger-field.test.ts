/**
 * @vitest-environment node
 *
 * The page-scoped id is its own contact. It is not checked as a phone number,
 * and a pasted `messenger:` address is stored as the id alone.
 */
import { describe, expect, it } from 'vitest'
import { createCustomerSchema } from '@/features/customers/Schema/customerSchema'

describe('customer Messenger id', () => {
  it('stores a pasted Twilio address as the page-scoped id', () => {
    const parsed = createCustomerSchema.parse({
      name: 'Pat',
      messengerPsid: 'messenger:4242',
    })
    expect(parsed.messengerPsid).toBe('4242')
    expect(parsed.phone).toBeUndefined()
  })

  it('accepts the bare id next to a real phone number', () => {
    const parsed = createCustomerSchema.parse({
      name: 'Pat',
      phone: '+1 555 123 4567',
      messengerPsid: '15551234567',
    })
    expect(parsed.phone).toBe('+1 555 123 4567')
    expect(parsed.messengerPsid).toBe('15551234567')
  })

  it('refuses an id that is not a Messenger token', () => {
    expect(
      createCustomerSchema.safeParse({ name: 'Pat', messengerPsid: 'not an id' }).success
    ).toBe(false)
  })

  it('leaves the field unset when the form does not send it', () => {
    expect(createCustomerSchema.parse({ name: 'Pat' }).messengerPsid).toBeUndefined()
  })
})
