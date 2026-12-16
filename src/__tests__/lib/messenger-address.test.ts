/**
 * @vitest-environment node
 *
 * Twilio's Messenger address is `messenger:<id>`, not a phone number.
 * https://www.twilio.com/docs/messaging/channels
 */
import { describe, expect, it } from 'vitest'
import {
  isMessengerAddress,
  messengerAddress,
  messengerListName,
  normalizeMessengerPsid,
  unknownSenderDefaults,
} from '@/lib/messenger-address'

describe('Twilio Messenger addresses', () => {
  it('recognises the channel prefix and ignores phone numbers', () => {
    expect(isMessengerAddress('messenger:4242')).toBe(true)
    expect(isMessengerAddress('  Messenger:AbC ')).toBe(true)
    expect(isMessengerAddress('+15551234567')).toBe(false)
    expect(isMessengerAddress('15551234567')).toBe(false)
    expect(isMessengerAddress('')).toBe(false)
  })

  it('stores the page-scoped id without the channel prefix', () => {
    expect(normalizeMessengerPsid('messenger:4242')).toBe('4242')
    expect(normalizeMessengerPsid('Messenger:AbC-1')).toBe('AbC-1')
    expect(normalizeMessengerPsid('4242')).toBe('4242')
    expect(normalizeMessengerPsid('not an id')).toBeNull()
    expect(normalizeMessengerPsid('')).toBeNull()
  })

  it('builds the address Twilio expects on From and To', () => {
    expect(messengerAddress('4242')).toBe('messenger:4242')
    expect(messengerAddress('messenger:999')).toBe('messenger:999')
    expect(messengerAddress('messenger:messenger:1')).toBeNull()
  })

  it('prefills the Messenger field for an unknown sender, and the phone for a number', () => {
    expect(unknownSenderDefaults('messenger:4242')).toEqual({ messengerPsid: '4242' })
    expect(unknownSenderDefaults('+15551234567')).toEqual({ phone: '+15551234567' })
  })

  it('labels a Messenger thread instead of showing the address as a phone number', () => {
    expect(messengerListName('messenger:4242', 'messenger:4242', 'Messenger')).toBe('Messenger')
    expect(messengerListName('Pat', 'messenger:4242', 'Messenger')).toBe('Pat')
    expect(messengerListName('+15551234567', '+15551234567', 'Messenger')).toBe('+15551234567')
  })
})
