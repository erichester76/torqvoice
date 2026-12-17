/**
 * Turning a typed part line into a stock item from the work order or quote.
 *
 * The dialog carries the line's values in so the shop only confirms them,
 * creates the part through the normal inventory action, hands the created
 * item back so the line becomes linked, and explains what stock quantity
 * means before anything is saved.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  createInventoryPart: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))
const { createInventoryPart, refresh, toastSuccess, toastError } = mocks

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}))
vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}))
vi.mock('@/features/inventory/Actions/inventoryActions', () => ({
  createInventoryPart: (...args: unknown[]) => mocks.createInventoryPart(...args),
}))

import { AddPartToInventoryDialog } from '@/features/inventory/Components/AddPartToInventoryDialog'

const INITIAL = {
  name: 'Cabin filter',
  partNumber: 'CF-7',
  category: 'Filters',
  unit: 'pcs',
  unitCost: 9.5,
  unitPrice: 13.3,
  quantity: 2,
}

function renderDialog(over: Partial<React.ComponentProps<typeof AddPartToInventoryDialog>> = {}) {
  const onCreated = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <AddPartToInventoryDialog
      open
      onOpenChange={onOpenChange}
      initial={INITIAL}
      onCreated={onCreated}
      {...over}
    />
  )
  return { onCreated, onOpenChange }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AddPartToInventoryDialog', () => {
  it('prefills the part fields and explains how stock quantity is used', () => {
    renderDialog()

    expect(screen.getByLabelText('Name *')).toHaveValue('Cabin filter')
    expect(screen.getByLabelText('Part Number')).toHaveValue('CF-7')
    expect(screen.getByLabelText('Quantity')).toHaveValue(2)
    expect(screen.getByLabelText('Unit Cost')).toHaveValue(9.5)
    expect(screen.getByLabelText('Sell Price')).toHaveValue(13.3)
    expect(
      screen.getByText(/Parts used on a work order are deducted when it is saved/)
    ).toBeInTheDocument()
  })

  it('creates the part, links it back, closes and refreshes the page', async () => {
    const created = {
      id: 'inv-new',
      name: 'Cabin filter',
      partNumber: 'CF-7',
      category: 'Filters',
      unit: 'pcs',
      unitCost: 9.5,
      sellPrice: 13.3,
      quantity: 2,
      trackStock: true,
    }
    createInventoryPart.mockResolvedValue({ success: true, data: created })
    const { onCreated, onOpenChange } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: 'Add Part' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created))
    expect(createInventoryPart).toHaveBeenCalledWith({
      name: 'Cabin filter',
      partNumber: 'CF-7',
      category: 'Filters',
      unit: 'pcs',
      quantity: 2,
      unitCost: 9.5,
      sellPrice: 13.3,
    })
    expect(toastSuccess).toHaveBeenCalledWith('Added "Cabin filter" to inventory')
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(refresh).toHaveBeenCalled()
  })

  it('says so when the user may not create inventory parts, keeping the dialog open', async () => {
    createInventoryPart.mockResolvedValue({
      success: false,
      forbidden: true,
      error: 'Forbidden',
    })
    const { onCreated, onOpenChange } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: 'Add Part' }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('You do not have permission to add inventory parts.')
    )
    expect(onCreated).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('reports a failed save without linking the row', async () => {
    createInventoryPart.mockResolvedValue({ success: false, error: 'Server refused it' })
    const { onCreated } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: 'Add Part' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Server refused it'))
    expect(onCreated).not.toHaveBeenCalled()
  })
})
