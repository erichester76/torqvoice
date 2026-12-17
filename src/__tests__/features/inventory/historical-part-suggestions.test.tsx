/**
 * Previously used parts on the work order and quote part lines.
 *
 * Typing a part that was billed before but is no longer in stock offers the
 * historical row. Picking it fills the line from the last bill without linking
 * stock, and the row then offers to add the part to inventory for a viewer who
 * may create inventory.
 */

import { useCallback, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TooltipProvider } from '@/components/ui/tooltip'

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
}))
vi.mock('@/features/inventory/Actions/inventoryActions', () => ({
  createInventoryPart: vi.fn(),
}))

import { QuotePartsEditor } from '@/features/quotes/Components/QuotePartsEditor'
import { emptyPart as emptyQuotePart } from '@/features/quotes/Components/quote-page-types'
import type { QuotePartInput } from '@/features/quotes/Components/quote-page-types'
import { emptyPart as emptyServicePart } from '@/features/vehicles/Components/service-edit/form-types'
import { PartsEditor } from '@/features/vehicles/Components/service-edit/PartsEditor'
import type { ServicePartInput } from '@/features/vehicles/Schema/serviceSchema'
import type { PreviousPart } from '@/features/inventory/Lib/partSuggestions'

const HISTORY: PreviousPart[] = [
  {
    name: 'Cabin filter',
    partNumber: 'CF-7',
    category: 'Filters',
    unit: 'pcs',
    unitCost: 9,
    markupPercent: 40,
    unitPrice: 12.6,
    lastUsedAt: '2025-06-01T10:00:00.000Z',
  },
]

function WorkOrderHarness({
  onChange,
  canAddToInventory = true,
}: {
  onChange: (rows: ServicePartInput[]) => void
  canAddToInventory?: boolean
}) {
  const [rows, setRows] = useState<ServicePartInput[]>([emptyServicePart()])
  onChange(rows)
  const update = useCallback(
    (index: number, field: keyof ServicePartInput, value: string | number) =>
      setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))),
    []
  )
  return (
    <TooltipProvider>
      <PartsEditor
        partItems={rows}
        setPartItems={setRows}
        updatePart={update}
        partsSubtotal={0}
        currencyCode="GBP"
        hasInventory={false}
        previousParts={HISTORY}
        canAddToInventory={canAddToInventory}
        onOpenInventory={vi.fn()}
      />
    </TooltipProvider>
  )
}

function QuoteHarness({
  onChange,
  canAddToInventory = true,
}: {
  onChange: (rows: QuotePartInput[]) => void
  canAddToInventory?: boolean
}) {
  const [rows, setRows] = useState<QuotePartInput[]>([emptyQuotePart()])
  onChange(rows)
  const update = useCallback(
    (index: number, field: keyof QuotePartInput, value: string | number | boolean | null) =>
      setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))),
    []
  )
  const t = (key: string) => key
  return (
    <QuotePartsEditor
      partItems={rows}
      currencyCode="GBP"
      partsSubtotal={0}
      onUpdate={update}
      onDelete={vi.fn()}
      onMove={vi.fn()}
      onAdd={vi.fn()}
      previousParts={HISTORY}
      canAddToInventory={canAddToInventory}
      t={t}
    />
  )
}

describe('a previously used part on a work order', () => {
  it('fills the line from the last bill without linking stock', async () => {
    const user = userEvent.setup()
    let rows: ServicePartInput[] = []
    render(<WorkOrderHarness onChange={(r) => (rows = r)} />)

    fireEvent.change(screen.getByPlaceholderText('Name *'), { target: { value: 'cabin' } })
    expect(screen.getByText('Previously used')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Cabin filter/ }))

    expect(rows[0]).toMatchObject({
      name: 'Cabin filter',
      partNumber: 'CF-7',
      category: 'Filters',
      unit: 'pcs',
      unitCost: 9,
      markupPercent: 40,
      unitPrice: 12.6,
    })
    expect(rows[0].inventoryPartId ?? null).toBeNull()
  })

  it('offers to add the typed line to inventory when the viewer may create parts', () => {
    render(<WorkOrderHarness onChange={vi.fn()} />)

    fireEvent.change(screen.getByPlaceholderText('Name *'), { target: { value: 'Cabin filter' } })
    const addButton = screen.getByRole('button', { name: 'Add to inventory' })
    fireEvent.click(addButton)

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('Name *')).toHaveValue('Cabin filter')
  })

  it('hides the add-to-inventory action from a viewer who cannot create parts', () => {
    render(<WorkOrderHarness onChange={vi.fn()} canAddToInventory={false} />)

    fireEvent.change(screen.getByPlaceholderText('Name *'), { target: { value: 'Cabin filter' } })
    expect(screen.queryByRole('button', { name: 'Add to inventory' })).toBeNull()
  })
})

describe('a previously used part on a quote', () => {
  it('fills the line from the last bill without linking stock', async () => {
    const user = userEvent.setup()
    let rows: QuotePartInput[] = []
    render(<QuoteHarness onChange={(r) => (rows = r)} />)

    fireEvent.change(screen.getByPlaceholderText('parts.namePlaceholder'), {
      target: { value: 'cabin' },
    })
    expect(screen.getByText('Previously used')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Cabin filter/ }))

    expect(rows[0]).toMatchObject({
      name: 'Cabin filter',
      partNumber: 'CF-7',
      category: 'Filters',
      unit: 'pcs',
      unitCost: 9,
      markupPercent: 40,
      unitPrice: 12.6,
      inventoryPartId: null,
    })
  })

  it('offers to add the typed line to inventory', () => {
    render(<QuoteHarness onChange={vi.fn()} />)

    fireEvent.change(screen.getByPlaceholderText('parts.namePlaceholder'), {
      target: { value: 'Cabin filter' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'parts.addToInventory' }))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('Name *')).toHaveValue('Cabin filter')
  })
})
