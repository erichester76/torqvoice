/**
 * An unknown Messenger sender is added as a customer with the page-scoped id,
 * not with that id written into the phone field.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const defaultsSeen: unknown[] = []

vi.mock('@/features/sms/Actions/getSmsConversationByNumber', () => ({
  getSmsConversationByNumber: vi.fn(async () => ({
    success: true,
    data: { messages: [], nextCursor: null },
  })),
}))

vi.mock('@/features/customers/Components/CustomerForm', () => ({
  CustomerForm: (props: { open: boolean; defaults?: unknown }) => {
    if (props.open) defaultsSeen.push(props.defaults)
    return null
  },
}))

import { UnknownSmsConversation } from '@/features/messaging/Components/UnknownSmsConversation'

beforeEach(() => {
  defaultsSeen.length = 0
})

function openAdd(contact: string) {
  render(<UnknownSmsConversation phone={contact} onCustomerAdded={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add as customer' }))
}

describe('adding an unknown sender', () => {
  it('prefills the Messenger id and not the phone when the address is messenger:', () => {
    openAdd('messenger:4242')
    expect(defaultsSeen.at(-1)).toEqual({ messengerPsid: '4242' })
  })

  it('still prefills the phone for an unknown number', () => {
    openAdd('+15551234567')
    expect(defaultsSeen.at(-1)).toEqual({ phone: '+15551234567' })
  })
})
