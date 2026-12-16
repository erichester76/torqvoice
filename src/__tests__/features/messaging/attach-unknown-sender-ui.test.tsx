/**
 * An unknown number or Messenger sender can be attached to a customer already
 * on file, not only added as a new customer. The picker searches the
 * workshop's customers; an SMS number that would replace an existing phone
 * waits for confirmation before anything is written.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// biome-ignore lint/suspicious/noEmptyBlockStatements: a stub that measures nothing
const noop = () => {}
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = noop
    unobserve = noop
    disconnect = noop
  }
)
Element.prototype.scrollIntoView = noop

const { searchCustomers, attachSenderToCustomer, getSmsConversationByNumber } = vi.hoisted(() => ({
  searchCustomers: vi.fn(),
  attachSenderToCustomer: vi.fn(),
  getSmsConversationByNumber: vi.fn(),
}))

vi.mock('@/features/sms/Actions/getSmsConversationByNumber', () => ({
  getSmsConversationByNumber: (...args: unknown[]) => getSmsConversationByNumber(...args),
}))

vi.mock('@/features/customers/Components/CustomerForm', () => ({
  CustomerForm: () => null,
}))

vi.mock('@/features/customers/Actions/customerActions', () => ({
  searchCustomers: (...args: unknown[]) => searchCustomers(...args),
}))

vi.mock('@/features/messaging/Actions/attachSenderToCustomer', () => ({
  attachSenderToCustomer: (...args: unknown[]) => attachSenderToCustomer(...args),
}))

import { UnknownSmsConversation } from '@/features/messaging/Components/UnknownSmsConversation'

const ADA = { id: 'cust_1', name: 'Ada Berg', company: 'Berg Auto' }

function renderUnknown(contact: string) {
  const onCustomerAdded = vi.fn()
  render(<UnknownSmsConversation phone={contact} onCustomerAdded={onCustomerAdded} />)
  return { onCustomerAdded }
}

async function openPicker(contact: string) {
  const callbacks = renderUnknown(contact)
  fireEvent.click(screen.getByRole('button', { name: 'Add to existing customer' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add to existing customer' })
  return { ...callbacks, dialog }
}

beforeEach(() => {
  vi.clearAllMocks()
  getSmsConversationByNumber.mockResolvedValue({
    success: true,
    data: { messages: [], nextCursor: null },
  })
  searchCustomers.mockResolvedValue({ success: true, data: [ADA] })
  attachSenderToCustomer.mockResolvedValue({
    success: true,
    data: { status: 'attached', customer: { id: 'cust_1', name: 'Ada Berg' }, claimed: 2 },
  })
})

describe('attaching an unknown sender to an existing customer', () => {
  it('offers the existing-customer action next to adding a new customer', () => {
    renderUnknown('+47 999 99 999')
    expect(screen.getByRole('button', { name: 'Add as customer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add to existing customer' })).toBeInTheDocument()
  })

  it('searches the workshop’s customers and attaches the SMS number', async () => {
    const { dialog, onCustomerAdded } = await openPicker('+47 999 99 999')
    const search = await screen.findByPlaceholderText('Search customers')
    expect(searchCustomers).toHaveBeenCalledWith(undefined)

    fireEvent.change(search, { target: { value: 'Ada' } })
    await waitFor(() => expect(searchCustomers).toHaveBeenCalledWith('Ada'))

    const option = await screen.findByRole('button', { name: /Ada Berg/ })
    expect(option).toBeInTheDocument()
    fireEvent.click(option)

    await waitFor(() =>
      expect(attachSenderToCustomer).toHaveBeenCalledWith(
        expect.objectContaining({
          contact: '+47 999 99 999',
          channel: 'sms',
          customerId: 'cust_1',
        })
      )
    )
    await waitFor(() =>
      expect(onCustomerAdded).toHaveBeenCalledWith({ id: 'cust_1', name: 'Ada Berg' })
    )
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('asks before replacing a phone number the customer already has', async () => {
    attachSenderToCustomer.mockResolvedValueOnce({
      success: true,
      data: {
        status: 'phone-confirmation',
        customer: { id: 'cust_1', name: 'Ada Berg' },
        existingPhone: '+47 123 45 678',
      },
    })
    attachSenderToCustomer.mockResolvedValueOnce({
      success: true,
      data: { status: 'attached', customer: { id: 'cust_1', name: 'Ada Berg' }, claimed: 2 },
    })

    const { onCustomerAdded } = await openPicker('+47 999 99 999')
    fireEvent.click(await screen.findByRole('button', { name: /Ada Berg/ }))

    expect(await screen.findByText("Replace the customer's phone number?")).toBeInTheDocument()
    expect(screen.getByText(/already has the phone number/)).toHaveTextContent('+47 123 45 678')
    expect(onCustomerAdded).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Replace phone number' }))
    await waitFor(() =>
      expect(attachSenderToCustomer).toHaveBeenLastCalledWith(
        expect.objectContaining({
          contact: '+47 999 99 999',
          channel: 'sms',
          customerId: 'cust_1',
          replacePhone: true,
        })
      )
    )
    await waitFor(() =>
      expect(onCustomerAdded).toHaveBeenCalledWith({ id: 'cust_1', name: 'Ada Berg' })
    )
  })

  it('attaches a Messenger sender by its page-scoped id, without a phone confirmation', async () => {
    const { onCustomerAdded } = await openPicker('messenger:4242')
    fireEvent.click(await screen.findByRole('button', { name: /Ada Berg/ }))

    await waitFor(() =>
      expect(attachSenderToCustomer).toHaveBeenCalledWith(
        expect.objectContaining({
          contact: 'messenger:4242',
          channel: 'messenger',
          customerId: 'cust_1',
        })
      )
    )
    await waitFor(() =>
      expect(onCustomerAdded).toHaveBeenCalledWith({ id: 'cust_1', name: 'Ada Berg' })
    )
    expect(screen.queryByText("Replace the customer's phone number?")).not.toBeInTheDocument()
  })

  it('shows the refusal and keeps the dialog open when attaching fails', async () => {
    attachSenderToCustomer.mockResolvedValue({
      success: false,
      error: 'Customer not found',
    })

    const { onCustomerAdded } = await openPicker('+47 999 99 999')
    fireEvent.click(await screen.findByRole('button', { name: /Ada Berg/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Customer not found')
    expect(screen.getByRole('dialog', { name: 'Add to existing customer' })).toBeInTheDocument()
    expect(onCustomerAdded).not.toHaveBeenCalled()
  })
})
