/**
 * Settings lists the workshop's own texts, and adds, edits and deletes them.
 * The message is stored as typed. Delete asks first.
 */

import type { ReactElement } from 'react'
import { fireEvent, render as renderBare, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '@/components/confirm-dialog'

const createUserSmsTemplate = vi.fn()
const updateUserSmsTemplate = vi.fn()
const deleteUserSmsTemplate = vi.fn()
const refresh = vi.fn()

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}))
vi.mock('@/features/sms/Actions/userSmsTemplateActions', () => ({
  createUserSmsTemplate: (input: unknown) => createUserSmsTemplate(input),
  updateUserSmsTemplate: (input: unknown) => updateUserSmsTemplate(input),
  deleteUserSmsTemplate: (input: unknown) => deleteUserSmsTemplate(input),
}))

import { UserSmsTemplates } from '@/features/sms/Components/UserSmsTemplates'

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

const TEMPLATES = [
  { id: '1', name: 'Closed Friday', body: 'We are closed Friday.' },
  { id: '2', name: 'Hello', body: 'Hello {customer_name}' },
]

const render = (ui: ReactElement) => renderBare(ui, { wrapper: ConfirmProvider })

beforeEach(() => {
  vi.clearAllMocks()
  createUserSmsTemplate.mockResolvedValue({ success: true, data: { id: '3' } })
  updateUserSmsTemplate.mockResolvedValue({ success: true, data: { id: '1' } })
  deleteUserSmsTemplate.mockResolvedValue({ success: true, data: { id: '1' } })
})

describe('the template list', () => {
  it('shows each template’s name and the message as it was written', () => {
    render(<UserSmsTemplates templates={TEMPLATES} />)

    expect(screen.getByText('Closed Friday')).toBeInTheDocument()
    expect(screen.getByText('We are closed Friday.')).toBeInTheDocument()
    expect(screen.getByText('Hello {customer_name}')).toBeInTheDocument()
  })

  it('says when the workshop has none yet', () => {
    render(<UserSmsTemplates templates={[]} />)
    expect(screen.getByText('No templates yet.')).toBeInTheDocument()
  })
})

describe('adding and editing', () => {
  it('opens a form and saves the name and message that were typed', async () => {
    render(<UserSmsTemplates templates={[]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add template' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Closed Friday' } })
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Hello {customer_name}, we are closed Friday.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(createUserSmsTemplate).toHaveBeenCalledWith({
        name: 'Closed Friday',
        body: 'Hello {customer_name}, we are closed Friday.',
      })
    )
    expect(toast.success).toHaveBeenCalledWith('Template saved')
    expect(refresh).toHaveBeenCalled()
  })

  it('does not save a template with no name', () => {
    render(<UserSmsTemplates templates={[]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add template' }))
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(createUserSmsTemplate).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('Give the template a name.')
  })

  it('tells the workshop when the name is already used', async () => {
    createUserSmsTemplate.mockResolvedValue({ success: false, error: 'duplicate_name' })
    render(<UserSmsTemplates templates={[]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add template' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Closed Friday' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A template with this name already exists.')
    )
  })

  it('saves a change to an existing template', async () => {
    render(<UserSmsTemplates templates={TEMPLATES} />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit Closed Friday' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Holiday hours' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(updateUserSmsTemplate).toHaveBeenCalledWith({
        id: '1',
        name: 'Holiday hours',
        body: 'We are closed Friday.',
      })
    )
  })
})

describe('deleting', () => {
  it('removes the template only after the workshop confirms', async () => {
    render(<UserSmsTemplates templates={TEMPLATES} />)

    fireEvent.click(screen.getByRole('button', { name: 'Delete Closed Friday' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(
      within(confirm).getByRole('heading', { name: 'Delete Closed Friday?' })
    ).toBeInTheDocument()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))

    expect(deleteUserSmsTemplate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Delete Closed Friday' }))
    const again = await screen.findByRole('alertdialog')
    fireEvent.click(within(again).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(deleteUserSmsTemplate).toHaveBeenCalledWith({ id: '1' }))
    expect(toast.success).toHaveBeenCalledWith('Template deleted')
  })
})
