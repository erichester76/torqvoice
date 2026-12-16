/**
 * The composer offers the workshop's templates by name and inserts the
 * filled message at the cursor. A template whose token this screen cannot
 * fill is left out. On a job that knows the share link, that template is
 * offered, and the system text the job already prepared stays in the box.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '@/components/confirm-dialog'

const listUserSmsTemplates = vi.fn()
const getSmsTemplates = vi.fn()
const searchSmsRecipients = vi.fn()
const sendSmsToCustomer = vi.fn()

vi.mock('@/features/sms/Actions/userSmsTemplateActions', () => ({
  listUserSmsTemplates: () => listUserSmsTemplates(),
}))
vi.mock('@/features/sms/Actions/smsActions', () => ({
  getSmsTemplates: () => getSmsTemplates(),
  searchSmsRecipients: (...args: unknown[]) => searchSmsRecipients(...args),
  sendSmsToCustomer: (input: unknown) => sendSmsToCustomer(input),
  getConversation: vi.fn(),
  deleteSmsMessage: vi.fn(),
}))
vi.mock('@/features/email/Actions/emailActions', () => ({
  sendNotificationEmail: vi.fn(),
}))
vi.mock('@/features/sms/Components/SharedNumberNotice', () => ({
  SharedNumberNotice: () => null,
}))

import { SmsTemplateMenu } from '@/features/sms/Components/SmsTemplateMenu'
import { NewSmsDialog } from '@/features/sms/Components/NewSmsDialog'
import { NotifyCustomerDialog } from '@/components/notify-customer-dialog'

const noop = () => undefined
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = noop
    unobserve = noop
    disconnect = noop
  }
)
Element.prototype.scrollIntoView = noop
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = noop

const USER = {
  success: true,
  data: {
    templates: [
      { id: '2', name: 'Reply YES', body: 'Reply YES to confirm.' },
      { id: '1', name: 'Closed Friday', body: 'We are closed Friday.' },
      { id: '3', name: 'Invoice link', body: 'View it here: {share_link}' },
      { id: '4', name: 'Hello', body: 'Hello {customer_name}' },
    ],
    companyName: 'Egeland Auto',
    currentUser: 'Ada Berg',
  },
}

const SYSTEM = {
  success: true,
  data: {
    templates: {
      'sms.template.invoiceReady': 'Invoice ready: {share_link}',
      'sms.template.statusReady': 'Your vehicle is ready for pickup!',
    },
    companyName: 'Egeland Auto',
    currentUser: 'Ada Berg',
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  listUserSmsTemplates.mockResolvedValue(USER)
  getSmsTemplates.mockResolvedValue(SYSTEM)
  searchSmsRecipients.mockResolvedValue({ success: true, data: [] })
})

async function openMenu() {
  const button = await screen.findByRole('button', { name: 'Templates' })
  await userEvent.click(button)
  return screen.findByRole('menu')
}

describe('the template menu', () => {
  it('lists fillable templates by name and inserts the filled message', async () => {
    const onPick = vi.fn()
    render(<SmsTemplateMenu onPick={onPick} variables={{ customer_name: 'Ada Berg' }} />)

    await openMenu()

    const items = screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))
    expect(items).toEqual([
      'Closed Friday',
      'Hello',
      'Reply YES',
      'Your vehicle is ready for pickup!',
    ])

    await userEvent.click(screen.getByRole('menuitem', { name: 'Hello' }))
    expect(onPick).toHaveBeenCalledWith('Hello Ada Berg')
  })

  it('hides the menu when nothing on this screen can be inserted whole', async () => {
    listUserSmsTemplates.mockResolvedValue({
      success: true,
      data: {
        templates: [{ id: '3', name: 'Invoice link', body: 'View it here: {share_link}' }],
        companyName: '',
        currentUser: '',
      },
    })
    getSmsTemplates.mockResolvedValue({
      success: true,
      data: {
        templates: { 'sms.template.invoiceReady': 'Invoice ready: {share_link}' },
        companyName: '',
        currentUser: '',
      },
    })

    render(<SmsTemplateMenu onPick={vi.fn()} />)

    await waitFor(() => expect(listUserSmsTemplates).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Templates' })).not.toBeInTheDocument()
  })
})

describe('a new message', () => {
  it('inserts the template at the cursor', async () => {
    render(
      <NewSmsDialog
        open
        onOpenChange={vi.fn()}
        defaultRecipient={{ id: 'c1', name: 'Ada Berg', company: null, phone: '+4790000000' }}
      />
    )

    const box = (await screen.findByLabelText('Message')) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Note: ' } })
    // The menu takes focus when it opens, so the caret has to be the one the
    // workshop left in the box, not wherever focus went.
    box.setSelectionRange(6, 6)
    fireEvent.select(box)

    await openMenu()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Closed Friday' }))

    expect(box).toHaveValue('Note: We are closed Friday.')
  })
})

describe('a job that knows the link', () => {
  const customer = {
    id: 'c1',
    name: 'Ada Berg',
    email: 'ada@example.com',
    phone: '+4790000000',
  }

  function show(variables?: { share_link?: string; vehicle?: string }) {
    render(
      <ConfirmProvider>
        <NotifyCustomerDialog
          open
          onOpenChange={vi.fn()}
          customer={customer}
          defaultMessage="Work has started on your vehicle."
          emailSubject="Status"
          smsEnabled
          emailEnabled={false}
          variables={variables}
        />
      </ConfirmProvider>
    )
  }

  it('keeps the system text and can insert a template that needs the link', async () => {
    show({ share_link: 'https://app.test/share/invoice/1', vehicle: '2019 Ford Edge' })

    const box = screen.getByDisplayValue(
      'Work has started on your vehicle.'
    ) as HTMLTextAreaElement
    box.focus()
    box.setSelectionRange(box.value.length, box.value.length)
    fireEvent.select(box)

    await openMenu()
    expect(screen.getByRole('menuitem', { name: 'Invoice link' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Invoice link' }))

    // The status text the job prepared stays. The link is inserted at the caret.
    expect(box).toHaveValue(
      'Work has started on your vehicle.View it here: https://app.test/share/invoice/1'
    )
  })

  it('leaves the share-link template out of a job that has no link', async () => {
    show({ vehicle: '2019 Ford Edge' })

    await openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Invoice link' })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Closed Friday' })).toBeInTheDocument()
  })
})
