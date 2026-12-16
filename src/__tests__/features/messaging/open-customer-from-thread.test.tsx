/**
 * From a conversation, the workshop can open the customer it belongs to.
 *
 * The header names them as a link, and the list has the same destination
 * beside the row rather than inside it, so choosing the thread and opening
 * the customer stay two different actions. A number or address with no
 * customer still has nowhere to go, and keeps the way it offers to add one.
 */
import { ConfirmProvider } from '@/components/confirm-dialog'
import type { InboxThread, MessagingChannel } from '@/features/messaging/Actions/inboxActions'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

vi.mock('@/features/sms/Actions/smsActions', () => ({
  deleteConversation: vi.fn(async () => ({ success: true })),
  getConversation: vi.fn(async () => ({
    success: true,
    data: {
      customerName: 'Ada Berg',
      customerPhone: '+4700000001',
      messages: [],
      nextCursor: null,
      platformSmsPerDay: null,
    },
  })),
  sendSmsToCustomer: vi.fn(),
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
  getTelegramConversation: vi.fn(async () => ({
    success: true,
    data: {
      customerName: 'Ada Berg',
      telegramChatId: '123',
      messages: [],
      nextCursor: null,
    },
  })),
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

// The add-customer form is a different screen. The button that opens it is
// what this inbox has to keep for an unknown number.
vi.mock('@/features/customers/Components/CustomerForm', () => ({
  CustomerForm: () => null,
}))

import { UnifiedInbox } from '@/features/messaging/Components/UnifiedInbox'

const CHANNELS: MessagingChannel[] = ['sms', 'whatsapp', 'email', 'telegram', 'portal']

function thread(over: Partial<InboxThread> = {}): InboxThread {
  const channel = over.channel ?? 'sms'
  const customerId = over.customerId === undefined ? 'cust-ada' : over.customerId
  return {
    key: over.key ?? `${channel}:${customerId ?? over.contact ?? 'unknown'}`,
    channel,
    customerId,
    name: over.name ?? (customerId ? 'Ada Berg' : '+4700000099'),
    contact: over.contact ?? (channel === 'email' ? 'ada@example.com' : '+4700000001'),
    lastMessage: over.lastMessage ?? 'The car is ready',
    lastDirection: over.lastDirection ?? 'inbound',
    lastAt: over.lastAt ?? '2026-12-16T10:00:00.000Z',
    unread: over.unread ?? 0,
  }
}

function renderInbox(threads: InboxThread[], emailState: 'off' | 'active' | 'ownVendor' = 'off') {
  return render(
    <ConfirmProvider>
      <UnifiedInbox threads={threads} channels={[]} emailState={emailState} />
    </ConfirmProvider>
  )
}

/** No way through to a customer record, including a disabled or blank one. */
function expectNoCustomerLink() {
  expect(screen.queryByRole('link', { name: /Open customer/ })).not.toBeInTheDocument()
  expect(screen.queryByText('Open customer')).not.toBeInTheDocument()
  for (const link of screen.queryAllByRole('link')) {
    expect(link.getAttribute('href') ?? '').not.toMatch(/^\/customers\//)
  }
}

describe('opening a customer from a message thread', () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn()
    Element.prototype.scrollIntoView = vi.fn()
  })

  it.each(
    CHANNELS
  )('links a %s thread to its customer from the list and from the header', async (channel) => {
    const user = userEvent.setup()
    renderInbox([
      thread({
        channel,
        customerId: 'cust-ada',
        name: 'Ada Berg',
        contact: channel === 'email' ? 'ada@example.com' : '+4700000001',
      }),
    ])

    const row = screen.getByRole('button', { name: /Ada Berg/ })
    const listLink = screen.getByRole('link', { name: 'Open customer, Ada Berg' })
    expect(listLink).toHaveAttribute('href', '/customers/cust-ada')
    expect(listLink.closest('button')).toBeNull()
    expect(row.contains(listLink)).toBe(false)

    await user.click(row)

    expect(screen.getByRole('link', { name: 'Ada Berg' })).toHaveAttribute(
      'href',
      '/customers/cust-ada'
    )
    const openCustomer = screen.getByRole('link', { name: 'Open customer' })
    expect(openCustomer).toHaveAttribute('href', '/customers/cust-ada')
    expect(openCustomer).toHaveTextContent('Open customer')
    expect(row.contains(screen.getByRole('link', { name: 'Open customer, Ada Berg' }))).toBe(false)
  })

  it('reaches the list control from the keyboard without opening the thread', async () => {
    const user = userEvent.setup()
    renderInbox([thread()])

    await user.tab()
    expect(screen.getByPlaceholderText('Search conversations')).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: /Ada Berg/ })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('link', { name: 'Open customer, Ada Berg' })).toHaveFocus()
    expect(screen.getByText('Pick a conversation')).toBeInTheDocument()
  })

  it('lets the row select the thread and the customer link leave it unselected', async () => {
    const user = userEvent.setup()
    renderInbox([thread()])

    await user.click(screen.getByRole('link', { name: 'Open customer, Ada Berg' }))
    expect(screen.getByText('Pick a conversation')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ada Berg' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Ada Berg/ }))
    expect(screen.queryByText('Pick a conversation')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ada Berg' })).toHaveAttribute(
      'href',
      '/customers/cust-ada'
    )
  })

  it('points each row at its own customer', () => {
    renderInbox([
      thread({ customerId: 'cust-ada', name: 'Ada Berg', key: 'sms:ada' }),
      thread({
        customerId: 'cust-bea',
        name: 'Bea Holm',
        contact: '+4700000002',
        key: 'whatsapp:bea',
        channel: 'whatsapp',
      }),
    ])

    expect(screen.getByRole('link', { name: 'Open customer, Ada Berg' })).toHaveAttribute(
      'href',
      '/customers/cust-ada'
    )
    expect(screen.getByRole('link', { name: 'Open customer, Bea Holm' })).toHaveAttribute(
      'href',
      '/customers/cust-bea'
    )
    expect(
      screen
        .getByRole('button', { name: /Ada Berg/ })
        .contains(screen.getByRole('link', { name: 'Open customer, Ada Berg' }))
    ).toBe(false)
    expect(
      screen
        .getByRole('button', { name: /Bea Holm/ })
        .contains(screen.getByRole('link', { name: 'Open customer, Bea Holm' }))
    ).toBe(false)
  })

  it('keeps add-as-customer on an unknown SMS thread and offers no customer link', async () => {
    const user = userEvent.setup()
    renderInbox([
      thread({
        channel: 'sms',
        customerId: null,
        name: '+4700000099',
        contact: '+4700000099',
        key: 'sms:+4700000099',
      }),
    ])

    expectNoCustomerLink()
    const row = screen.getByRole('button', { name: /\+4700000099/ })
    expect(row.querySelector('a')).toBeNull()

    await user.click(row)

    expectNoCustomerLink()
    expect(screen.queryByRole('link', { name: '+4700000099' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add as customer' })).toBeInTheDocument()
    expect(
      screen.getByText('This number belongs to no customer yet. Add them as a customer to reply.')
    ).toBeInTheDocument()
  })

  it('keeps the add-them sentence on an unmatched WhatsApp thread', async () => {
    const user = userEvent.setup()
    renderInbox([
      thread({
        channel: 'whatsapp',
        customerId: null,
        name: '+4700000099',
        contact: '+4700000099',
        key: 'whatsapp:+4700000099',
      }),
    ])

    expectNoCustomerLink()
    await user.click(screen.getByRole('button', { name: /\+4700000099/ }))

    expectNoCustomerLink()
    expect(
      screen.getByText('This number belongs to no customer yet. Add them as a customer to reply.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add as customer' })).not.toBeInTheDocument()
  })

  it('keeps the add-them sentence on an unmatched email thread', async () => {
    const user = userEvent.setup()
    renderInbox(
      [
        thread({
          channel: 'email',
          customerId: null,
          name: 'ada@example.com',
          contact: 'ada@example.com',
          key: 'email:ada@example.com',
        }),
      ],
      'active'
    )

    expectNoCustomerLink()
    await user.click(screen.getByRole('button', { name: /ada@example.com/ }))

    expectNoCustomerLink()
    expect(screen.queryByRole('link', { name: 'ada@example.com' })).not.toBeInTheDocument()
    expect(
      screen.getByText('This address belongs to no customer yet. Add them as a customer to reply.')
    ).toBeInTheDocument()
  })
})
