/**
 * Opening a Messenger thread in the Messages inbox passes the customer's
 * phone and last inbound Messenger message into the shared conversation, so
 * its countdown, lock and SMS fallback work there as well as on the customer
 * page.
 */
import { ConfirmProvider } from '@/components/confirm-dialog'
import type { InboxThread } from '@/features/messaging/Actions/inboxActions'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

const getMessengerConversation = vi.fn()

vi.mock('@/features/sms/Actions/smsActions', () => ({
  deleteConversation: vi.fn(),
  deleteMessengerConversation: vi.fn(),
  getConversation: vi.fn(),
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

vi.mock('@/features/customers/Components/CustomerForm', () => ({
  CustomerForm: () => null,
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { UnifiedInbox } from '@/features/messaging/Components/UnifiedInbox'

const THREAD: InboxThread = {
  key: 'messenger:cust-ada',
  channel: 'messenger',
  customerId: 'cust-ada',
  name: 'Ada Berg',
  contact: 'messenger:4242',
  lastMessage: 'Hi from Messenger',
  lastDirection: 'inbound',
  lastAt: '2026-12-16T10:00:00.000Z',
  unread: 0,
}

function renderInbox() {
  render(
    <ConfirmProvider>
      <UnifiedInbox threads={[THREAD]} channels={[]} emailState="off" />
    </ConfirmProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: /Ada Berg/ }))
}

beforeEach(() => {
  getMessengerConversation.mockReset()
  Element.prototype.scrollTo = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
})

describe('Messenger reply window in the inbox', () => {
  it('shows the countdown from the customer last inbound message', async () => {
    getMessengerConversation.mockResolvedValue({
      success: true,
      data: {
        customerName: 'Ada Berg',
        customerPhone: '+4790000000',
        messengerPsid: '4242',
        lastInboundAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        messages: [],
        nextCursor: null,
      },
    })

    renderInbox()

    await waitFor(() =>
      expect(screen.getByText(/You can reply on Messenger for \d+h \d+m/)).toBeInTheDocument()
    )
  })

  it('locks the composer and suggests SMS when the customer has not written yet', async () => {
    getMessengerConversation.mockResolvedValue({
      success: true,
      data: {
        customerName: 'Ada Berg',
        customerPhone: '+4790000000',
        messengerPsid: '4242',
        lastInboundAt: null,
        messages: [],
        nextCursor: null,
      },
    })

    renderInbox()

    await waitFor(() =>
      expect(
        screen.getByText(/You have not received a Messenger message from this customer yet/)
      ).toBeInTheDocument()
    )
    expect(screen.getByText(/You can send them an SMS instead/)).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('Waiting for the customer to message you on Messenger')
    ).toBeDisabled()
  })

  it('does not suggest SMS when the customer has no phone number', async () => {
    getMessengerConversation.mockResolvedValue({
      success: true,
      data: {
        customerName: 'Ada Berg',
        customerPhone: null,
        messengerPsid: '4242',
        lastInboundAt: null,
        messages: [],
        nextCursor: null,
      },
    })

    renderInbox()

    await waitFor(() =>
      expect(
        screen.getByText(/You have not received a Messenger message from this customer yet/)
      ).toBeInTheDocument()
    )
    expect(screen.queryByText(/SMS instead/)).not.toBeInTheDocument()
  })
})
