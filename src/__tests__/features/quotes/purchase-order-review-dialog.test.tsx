/**
 * The review step before converting a quote whose linked parts are short:
 * suggestions default to ordering the shortfall, can be trimmed or skipped,
 * and the confirmed lines carry the vendor chosen for each part.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PurchaseOrderReviewDialog } from '@/features/quotes/Components/PurchaseOrderReviewDialog'
import { act, renderHook } from '@testing-library/react'

// cmdk measures its list; jsdom has no ResizeObserver.
class NoResize {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}
vi.stubGlobal('ResizeObserver', NoResize)
Element.prototype.scrollIntoView = vi.fn()

const SUGGESTIONS = [
  {
    inventoryPartId: 'p1',
    name: 'Brake pad',
    partNumber: 'BP-1',
    unit: 'pcs',
    requestedQuantity: 4,
    availableQuantity: 1,
    shortage: 3,
    unitCost: 20,
    vendorId: 'v1',
    vendorName: 'Mekonomen',
  },
]

const VENDORS = [
  { id: 'v1', name: 'Mekonomen' },
  { id: 'v2', name: 'Bilxtra' },
]

describe('PurchaseOrderReviewDialog', () => {
  it('defaults to the shortfall and sends the selected lines on confirm', async () => {
    const onConfirm = vi.fn()
    render(
      <PurchaseOrderReviewDialog
        open
        onOpenChange={vi.fn()}
        suggestions={SUGGESTIONS}
        vendors={VENDORS}
        onConfirm={onConfirm}
      />
    )

    const quantity = screen.getByLabelText('Order quantity for Brake pad')
    expect(quantity).toHaveValue(3)
    fireEvent.change(quantity, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create orders and convert' }))

    expect(onConfirm).toHaveBeenCalledWith([
      { inventoryPartId: 'p1', vendorId: 'v1', quantity: 2, unitCost: 20 },
    ])
  })

  it('lets a line be skipped, converting without orders when none are selected', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <PurchaseOrderReviewDialog
        open
        onOpenChange={vi.fn()}
        suggestions={SUGGESTIONS}
        vendors={VENDORS}
        onConfirm={onConfirm}
      />
    )

    await user.click(screen.getByRole('checkbox', { name: 'Order Brake pad' }))
    expect(screen.getByLabelText('Order quantity for Brake pad')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Convert without orders' }))
    expect(onConfirm).toHaveBeenCalledWith([])
  })

  it('lets the vendor be changed for a suggested line', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <PurchaseOrderReviewDialog
        open
        onOpenChange={vi.fn()}
        suggestions={SUGGESTIONS}
        vendors={VENDORS}
        onConfirm={onConfirm}
      />
    )

    await user.click(screen.getByRole('combobox', { name: 'Vendor for Brake pad' }))
    await user.click(await screen.findByText('Bilxtra'))
    await user.click(screen.getByRole('button', { name: 'Create orders and convert' }))

    expect(onConfirm).toHaveBeenCalledWith([
      { inventoryPartId: 'p1', vendorId: 'v2', quantity: 3, unitCost: 20 },
    ])
  })
})

const mocks = vi.hoisted(() => ({
  suggestions: vi.fn(),
  vendors: vi.fn(),
}))
vi.mock('@/features/inventory/Actions/purchaseOrderActions', () => ({
  getQuotePurchaseSuggestions: (...args: unknown[]) => mocks.suggestions(...args),
}))
vi.mock('@/features/inventory/Actions/vendorActions', () => ({
  getVendors: (...args: unknown[]) => mocks.vendors(...args),
}))

import { usePurchaseOrderReview } from '@/features/quotes/Components/usePurchaseOrderReview'

describe('usePurchaseOrderReview', () => {
  it('holds the conversion on the review dialog when parts are short, then proceeds with the choices', async () => {
    mocks.suggestions.mockResolvedValue({ success: true, data: SUGGESTIONS })
    mocks.vendors.mockResolvedValue({ success: true, data: VENDORS })
    const { result } = renderHook(() => usePurchaseOrderReview({ quoteId: 'q1' }))
    const proceed = vi.fn(async () => undefined)

    await act(async () => {
      await result.current.begin(proceed)
    })
    expect(proceed).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
    expect(result.current.suggestions).toEqual(SUGGESTIONS)

    await act(async () => {
      await result.current.confirm([
        { inventoryPartId: 'p1', vendorId: 'v1', quantity: 2, unitCost: 20 },
      ])
    })
    expect(proceed).toHaveBeenCalledWith([
      { inventoryPartId: 'p1', vendorId: 'v1', quantity: 2, unitCost: 20 },
    ])
    await waitFor(() => expect(result.current.open).toBe(false))
  })

  it('converts straight away when there is no shortage', async () => {
    mocks.suggestions.mockResolvedValue({ success: true, data: [] })
    mocks.vendors.mockResolvedValue({ success: true, data: VENDORS })
    const { result } = renderHook(() => usePurchaseOrderReview({ quoteId: 'q1' }))
    const proceed = vi.fn(async () => undefined)
    await act(async () => {
      await result.current.begin(proceed)
    })
    expect(proceed).toHaveBeenCalledWith([])
    expect(result.current.open).toBe(false)
  })
})
