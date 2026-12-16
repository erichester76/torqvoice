/**
 * The customer page has a Messenger tab when the customer stores a Messenger
 * id or already has Messenger messages, and that tab opens the Messenger
 * conversation with its reply-window metadata.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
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
vi.mock('@/features/sms/Components/SmsConversation', () => ({
  SmsConversation: (props: {
    transport?: string
    customerPhone?: string | null
    initialLastInboundAt?: string | Date | null
    initialMessages?: { id: string; body: string }[]
  }) => (
    <div
      data-testid="conversation"
      data-transport={props.transport ?? 'sms'}
      data-phone={props.customerPhone ?? ''}
      data-last={
        props.initialLastInboundAt ? new Date(props.initialLastInboundAt).toISOString() : ''
      }
    >
      {props.initialMessages?.map((message) => (
        <p key={message.id}>{message.body}</p>
      ))}
    </div>
  ),
}))
vi.mock('@/features/whatsapp/Components/WhatsappConversation', () => ({
  WhatsappConversation: () => null,
}))
vi.mock('@/features/telegram/Components/TelegramConversation', () => ({
  TelegramConversation: () => null,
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
  email: null,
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

const MESSAGE = {
  id: 'm1',
  direction: 'inbound',
  body: 'Hi from Messenger',
  status: 'received',
  createdAt: '2026-12-16T10:00:00.000Z',
  fromNumber: 'messenger:4242',
  toNumber: 'messenger:111222333',
}

beforeEach(() => {
  currentParams = new URLSearchParams()
  replace.mockClear()
})

describe('customer page Messenger tab', () => {
  it('shows the tab when the customer has a Messenger id', () => {
    render(<CustomerDetailClient customer={customer({ messengerPsid: '4242' })} messengerEnabled />)

    expect(screen.getByRole('button', { name: 'Messenger' })).toBeInTheDocument()
  })

  it('shows the tab when the customer has existing Messenger messages', () => {
    render(
      <CustomerDetailClient
        customer={customer()}
        messengerEnabled
        messengerMessages={[MESSAGE]}
      />
    )

    expect(screen.getByRole('button', { name: 'Messenger' })).toBeInTheDocument()
  })

  it('hides the tab when there is neither a Messenger id nor Messenger messages', () => {
    render(<CustomerDetailClient customer={customer()} messengerEnabled />)

    expect(screen.queryByRole('button', { name: 'Messenger' })).not.toBeInTheDocument()
  })

  it('selects the Messenger tab through the address', () => {
    currentParams = new URLSearchParams('tab=messenger')

    render(
      <CustomerDetailClient
        customer={customer({ messengerPsid: '4242' })}
        messengerEnabled
        messengerMessages={[MESSAGE]}
        messengerNextCursor="cursor-1"
        messengerLastInboundAt={new Date('2026-12-16T10:00:00.000Z')}
      />
    )

    const conversation = screen.getByTestId('conversation')
    expect(conversation).toHaveAttribute('data-transport', 'messenger')
    expect(conversation).toHaveAttribute('data-phone', '+4790000000')
    expect(conversation).toHaveAttribute('data-last', '2026-12-16T10:00:00.000Z')
    expect(within(conversation).getByText('Hi from Messenger')).toBeInTheDocument()
  })

  it('puts the Messenger tab into the address when clicked', () => {
    render(<CustomerDetailClient customer={customer({ messengerPsid: '4242' })} messengerEnabled />)

    fireEvent.click(screen.getByRole('button', { name: 'Messenger' }))

    expect(replace).toHaveBeenCalledWith(expect.stringContaining('tab=messenger'), {
      scroll: false,
    })
  })
})
