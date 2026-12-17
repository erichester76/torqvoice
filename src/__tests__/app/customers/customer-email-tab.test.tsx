/**
 * The customer page has an Email tab when the workshop has an email channel
 * and the customer has an address, showing the same conversation the inbox
 * shows for them.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let currentParams = new URLSearchParams()
const replace = vi.fn((url: string) => {
  const query = url.split('?')[1] ?? ''
  currentParams = new URLSearchParams(query)
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace }),
  useSearchParams: () => currentParams,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/features/customers/Actions/customerActions', () => ({
  updateServiceRequest: vi.fn(),
  createWorkOrderFromRequest: vi.fn(),
}))
vi.mock('@/features/settings/Actions/timezoneActions', () => ({ adoptDetectedTimezone: vi.fn() }))
vi.mock('@/features/ai/Components/AskAiSheet', () => ({ AskAiSheet: () => null }))
vi.mock('@/features/sms/Components/SmsConversation', () => ({ SmsConversation: () => null }))
vi.mock('@/features/whatsapp/Components/WhatsappConversation', () => ({
  WhatsappConversation: () => null,
}))
vi.mock('@/features/telegram/Components/TelegramConversation', () => ({
  TelegramConversation: () => null,
}))
vi.mock('@/features/messaging/Components/EmailConversation', () => ({
  EmailConversation: (props: {
    thread: { customerId: string | null; name: string; address: string }
    emailState: string
  }) => (
    <div
      data-testid="email-conversation"
      data-customer={props.thread.customerId ?? ''}
      data-address={props.thread.address}
      data-state={props.emailState}
    />
  ),
}))
vi.mock('@/features/customers/Components/CustomerForm', () => ({ CustomerForm: () => null }))
vi.mock('@/features/vehicles/Components/VehicleForm', () => ({ VehicleForm: () => null }))
vi.mock('@/features/sms/Components/SendSmsDialog', () => ({ SendSmsDialog: () => null }))
vi.mock('@/features/telegram/Components/TelegramQrCode', () => ({ TelegramQrCode: () => null }))
vi.mock('@/features/portal/Components/ServiceRequestFiles', () => ({
  ServiceRequestFiles: () => null,
}))

import { CustomerDetailClient } from '@/app/(authenticated)/customers/[id]/customer-detail-client'

const customer = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  customerNumber: null,
  name: 'Ada Berg',
  email: 'ada@example.com',
  phone: '+4790000000',
  messengerPsid: null,
  address: null,
  company: null,
  taxId: null,
  taxExempt: false,
  notes: null,
  vehicles: [],
  ...over,
})

beforeEach(() => {
  currentParams = new URLSearchParams()
  replace.mockClear()
})

describe('customer page Email tab', () => {
  it('shows the tab when the email channel is live and the customer has an address', () => {
    render(<CustomerDetailClient customer={customer()} emailState="active" />)

    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument()
  })

  it('keeps history visible for a cloud workshop on its own vendor', () => {
    render(<CustomerDetailClient customer={customer()} emailState="ownVendor" />)

    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument()
  })

  it('hides the tab when the email channel is off', () => {
    render(<CustomerDetailClient customer={customer()} emailState="off" />)

    expect(screen.queryByRole('button', { name: 'Email' })).not.toBeInTheDocument()
  })

  it('hides the tab when the customer has no email address', () => {
    render(<CustomerDetailClient customer={customer({ email: null })} emailState="active" />)

    expect(screen.queryByRole('button', { name: 'Email' })).not.toBeInTheDocument()
  })

  it('opens the customer conversation when the address asks for the email tab', () => {
    currentParams = new URLSearchParams('tab=email')

    render(<CustomerDetailClient customer={customer()} emailState="active" />)

    const conversation = screen.getByTestId('email-conversation')
    expect(conversation).toHaveAttribute('data-customer', 'c1')
    expect(conversation).toHaveAttribute('data-address', 'ada@example.com')
    expect(conversation).toHaveAttribute('data-state', 'active')
  })

  it('puts the email tab into the address when clicked', () => {
    render(<CustomerDetailClient customer={customer()} emailState="active" />)

    fireEvent.click(screen.getByRole('button', { name: 'Email' }))

    expect(replace).toHaveBeenCalledWith(expect.stringContaining('tab=email'), {
      scroll: false,
    })
  })
})
