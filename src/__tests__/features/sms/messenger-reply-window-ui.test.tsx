/**
 * A Messenger thread states how long Meta's 24-hour reply window has left,
 * counts down while open, and locks the composer once it closes or when the
 * customer has never written on Messenger. When the customer has a phone the
 * notice suggests SMS instead.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfirmProvider } from '@/components/confirm-dialog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getMessengerConversation = vi.fn()
const sendMessengerToCustomer = vi.fn()
const getConversation = vi.fn()
const sendSmsToCustomer = vi.fn()
const deleteSmsMessage = vi.fn()

vi.mock('@/features/sms/Actions/smsActions', () => ({
  getMessengerConversation: (...args: unknown[]) => getMessengerConversation(...args),
  sendMessengerToCustomer: (...args: unknown[]) => sendMessengerToCustomer(...args),
  getConversation: (...args: unknown[]) => getConversation(...args),
  sendSmsToCustomer: (...args: unknown[]) => sendSmsToCustomer(...args),
  deleteSmsMessage: (...args: unknown[]) => deleteSmsMessage(...args),
}))
// Reads the workshop's saved texts on its own; not what is under test.
vi.mock('@/features/sms/Components/SmsTemplateMenu', () => ({ SmsTemplateMenu: () => null }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { SmsConversation } from '@/features/sms/Components/SmsConversation'

const NOW = new Date('2026-12-16T12:00:00.000Z')

function renderMessenger(props: Partial<React.ComponentProps<typeof SmsConversation>> = {}) {
  return render(
    <ConfirmProvider>
      <SmsConversation
        customerId="cust-1"
        customerName="Ada Berg"
        customerPhone="+4790000000"
        initialMessages={[]}
        initialNextCursor={null}
        transport="messenger"
        {...props}
      />
    </ConfirmProvider>
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  getMessengerConversation.mockReset()
  sendMessengerToCustomer.mockReset()
  Element.prototype.scrollTo = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Messenger reply window in the conversation', () => {
  it('shows the time left from the last inbound message in hours and minutes', () => {
    const lastInbound = new Date('2026-12-16T10:00:00.000Z')

    renderMessenger({ initialLastInboundAt: lastInbound })

    expect(screen.getByText('You can reply on Messenger for 22h 0m')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Message Ada Berg...')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  })

  it('counts down live and locks the composer once 24 hours have elapsed', () => {
    // 23h 58m ago, so two minutes remain.
    renderMessenger({ initialLastInboundAt: new Date('2026-12-15T12:02:00.000Z') })

    expect(screen.getByText('You can reply on Messenger for 2m')).toBeInTheDocument()
    const box = screen.getByPlaceholderText('Message Ada Berg...')
    expect(box).toBeEnabled()

    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByText('You can reply on Messenger for 1m')).toBeInTheDocument()
    expect(box).toBeEnabled()

    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.queryByText(/You can reply on Messenger/)).not.toBeInTheDocument()
    expect(screen.getByText(/The 24-hour Messenger reply window has closed/)).toBeInTheDocument()
    expect(screen.getByText(/You can send them an SMS instead/)).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('Waiting for the customer to message you on Messenger')
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  })

  it('locks the composer when the customer has never written on Messenger', () => {
    renderMessenger({ initialLastInboundAt: null })

    expect(
      screen.getByText(/You have not received a Messenger message from this customer yet/)
    ).toBeInTheDocument()
    expect(screen.getByText(/You can send them an SMS instead/)).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('Waiting for the customer to message you on Messenger')
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  })

  it('does not suggest SMS when the customer has no phone number', () => {
    renderMessenger({ initialLastInboundAt: null, customerPhone: null })

    expect(
      screen.getByText(/You have not received a Messenger message from this customer yet/)
    ).toBeInTheDocument()
    expect(screen.queryByText(/SMS instead/)).not.toBeInTheDocument()
  })

  it('leaves SMS conversations without the Messenger window notice', () => {
    render(
      <ConfirmProvider>
        <SmsConversation
          customerId="cust-1"
          customerName="Ada Berg"
          customerPhone="+4790000000"
          initialMessages={[]}
          initialNextCursor={null}
        />
      </ConfirmProvider>
    )

    expect(screen.queryByText(/Messenger/)).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Message Ada Berg...')).toBeEnabled()
  })
})

it('sends a Messenger reply while the 24-hour window is open', async () => {
  vi.useRealTimers()
  const lastInbound = new Date(Date.now() - 60_000)
  sendMessengerToCustomer.mockResolvedValue({ success: true })
  getMessengerConversation.mockResolvedValue({
    success: true,
    data: {
      messages: [],
      nextCursor: null,
      customerName: 'Ada Berg',
      customerPhone: '+4790000000',
      messengerPsid: '4242',
      lastInboundAt: lastInbound,
    },
  })
  renderMessenger({ initialLastInboundAt: lastInbound })

  const box = screen.getByPlaceholderText('Message Ada Berg...')
  fireEvent.change(box, { target: { value: 'Ready for pickup' } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  })

  await waitFor(() =>
    expect(sendMessengerToCustomer).toHaveBeenCalledWith({
      customerId: 'cust-1',
      body: 'Ready for pickup',
    })
  )
})
