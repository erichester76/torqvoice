/**
 * Attaching an unknown thread to a customer moves the open thread under that
 * customer, with the same conversation the customer's other messages show.
 */
import { ConfirmProvider } from '@/components/confirm-dialog'
import type { InboxThread, MessagingChannel } from '@/features/messaging/Actions/inboxActions'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
Element.prototype.scrollTo = noop

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/messages',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('next/link', async () => {
  const React = await import('react')
  return {
    default: React.forwardRef<
      HTMLAnchorElement,
      { href: string; children?: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>
    >(function NextLink({ href, children, ...rest }, ref) {
      return (
        <a ref={ref} href={href} {...rest}>
          {children}
        </a>
      )
    }),
  }
})

const { searchCustomers, attachSenderToCustomer, getConversation, getMessengerConversation } =
  vi.hoisted(() => ({
    searchCustomers: vi.fn(),
    attachSenderToCustomer: vi.fn(),
    getConversation: vi.fn(),
    getMessengerConversation: vi.fn(),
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

vi.mock('@/features/sms/Actions/smsActions', () => ({
  deleteConversation: vi.fn(async () => ({ success: true })),
  deleteMessengerConversation: vi.fn(async () => ({ success: true })),
  getConversation: (...args: unknown[]) => getConversation(...args),
  getMessengerConversation: (...args: unknown[]) => getMessengerConversation(...args),
  sendSmsToCustomer: vi.fn(),
  sendMessengerToCustomer: vi.fn(),
  deleteSmsMessage: vi.fn(),
  getSmsTemplates: vi.fn(async () => ({ success: false })),
  searchSmsRecipients: vi.fn(async () => ({ success: true, data: [] })),
}))

vi.mock('@/features/sms/Actions/getSmsConversationByNumber', () => ({
  getSmsConversationByNumber: vi.fn(async () => ({
    success: true,
    data: { messages: [], nextCursor: null },
  })),
}))

vi.mock('@/features/sms/Actions/deleteSmsConversationByNumber', () => ({
  deleteSmsConversationByNumber: vi.fn(),
}))

vi.mock('@/features/telegram/Actions/telegramActions', () => ({
  deleteTelegramConversation: vi.fn(),
  getTelegramConversation: vi.fn(async () => ({ success: false })),
  sendTelegramToCustomer: vi.fn(),
  deleteTelegramMessage: vi.fn(),
}))

vi.mock('@/features/whatsapp/Actions/whatsappActions', () => ({
  deleteWhatsappConversation: vi.fn(),
  deleteWhatsappConversationByPhone: vi.fn(),
  getWhatsappConversation: vi.fn(async () => ({ success: true, data: [] })),
  getWhatsappConversationByPhone: vi.fn(async () => ({ success: true, data: [] })),
  getWhatsappWindowState: vi.fn(async () => ({
    success: true,
    data: { open: true, hasTemplate: false, hasMediaTemplate: false },
  })),
  sendWhatsappToCustomer: vi.fn(),
  deleteWhatsappMessage: vi.fn(),
  searchWhatsappRecipients: vi.fn(),
}))

vi.mock('@/features/messaging/Actions/inboxActions', () => ({
  getInboxThreads: vi.fn(),
  markThreadRead: vi.fn(async () => ({ success: true, data: { marked: 0 } })),
  markThreadUnread: vi.fn(),
}))

vi.mock('@/features/messaging/Actions/emailThreadActions', () => ({
  deleteEmailConversation: vi.fn(),
  getEmailConversation: vi.fn(async () => ({ success: false })),
  sendEmailMessage: vi.fn(),
  searchEmailRecipients: vi.fn(),
}))

vi.mock('@/features/messaging/Actions/portalThreadActions', () => ({
  deletePortalConversation: vi.fn(),
  getPortalConversation: vi.fn(async () => ({ success: false })),
  sendPortalReply: vi.fn(),
  markPortalMessagesSeen: vi.fn(),
}))

import { UnifiedInbox } from '@/features/messaging/Components/UnifiedInbox'

const CHANNELS: MessagingChannel[] = ['sms', 'messenger']

function unknownThread(over: Partial<InboxThread> = {}): InboxThread {
  const channel = over.channel ?? 'sms'
  const contact = over.contact ?? (channel === 'messenger' ? 'messenger:4242' : '+47 999 99 999')
  return {
    key: over.key ?? `${channel}:${contact}`,
    channel,
    customerId: null,
    name: contact,
    contact,
    lastMessage: 'Hi',
    lastDirection: 'inbound',
    lastAt: '2026-12-16T10:00:00.000Z',
    unread: 0,
    ...over,
  }
}

function renderInbox(threads: InboxThread[], onChanged = vi.fn()) {
  render(
    <ConfirmProvider>
      <UnifiedInbox threads={threads} channels={CHANNELS} emailState="off" onChanged={onChanged} />
    </ConfirmProvider>
  )
  return { onChanged }
}

beforeEach(() => {
  vi.clearAllMocks()
  searchCustomers.mockResolvedValue({
    success: true,
    data: [{ id: 'cust_1', name: 'Ada Berg', company: null }],
  })
  attachSenderToCustomer.mockResolvedValue({
    success: true,
    data: { status: 'attached', customer: { id: 'cust_1', name: 'Ada Berg' }, claimed: 1 },
  })
  getConversation.mockResolvedValue({
    success: true,
    data: {
      customerName: 'Ada Berg',
      customerPhone: '+47 999 99 999',
      messages: [],
      nextCursor: null,
      platformSmsPerDay: null,
    },
  })
  getMessengerConversation.mockResolvedValue({
    success: true,
    data: {
      customerName: 'Ada Berg',
      customerPhone: null,
      messages: [],
      nextCursor: null,
      lastInboundAt: null,
    },
  })
})

describe('attaching an unknown thread from the inbox', () => {
  it('moves an SMS thread under the chosen customer', async () => {
    const user = userEvent.setup()
    const { onChanged } = renderInbox([unknownThread()])

    await user.click(screen.getByRole('button', { name: /\+47 999 99 999/ }))
    await user.click(await screen.findByRole('button', { name: 'Add to existing customer' }))
    const option = await screen.findByRole('button', { name: /Ada Berg/ })
    await user.click(option)

    await waitFor(() => expect(getConversation).toHaveBeenCalledWith('cust_1'))
    expect(onChanged).toHaveBeenCalled()
    expect(screen.getByText('Ada Berg')).toBeInTheDocument()
  })

  it('moves a Messenger thread under the chosen customer', async () => {
    const user = userEvent.setup()
    const { onChanged } = renderInbox([unknownThread({ channel: 'messenger' })])

    await user.click(screen.getByRole('button', { name: /Messenger.*Hi/ }))
    await user.click(await screen.findByRole('button', { name: 'Add to existing customer' }))
    const option = await screen.findByRole('button', { name: /Ada Berg/ })
    await user.click(option)

    await waitFor(() =>
      expect(attachSenderToCustomer).toHaveBeenCalledWith(
        expect.objectContaining({
          contact: 'messenger:4242',
          channel: 'messenger',
          customerId: 'cust_1',
        })
      )
    )
    await waitFor(() => expect(getMessengerConversation).toHaveBeenCalledWith('cust_1'))
    expect(onChanged).toHaveBeenCalled()
  })
})
