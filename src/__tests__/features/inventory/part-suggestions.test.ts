/**
 * Historical part suggestions offered beside current stock.
 *
 * A shop that fixed the same brake job last year should see the part it used
 * when typing it again, even when the part is no longer stocked. Those
 * suggestions are reference only: picking one fills the line from the last
 * bill without linking it to inventory, because there is no stock to link to.
 * Current stock always wins when both know the same part.
 */

import { describe, expect, it } from 'vitest'
import {
  mergePartSuggestions,
  type PartSuggestion,
  type PreviousPart,
} from '@/features/inventory/Lib/partSuggestions'

const STOCK: PartSuggestion = {
  id: 'inv-1',
  name: 'Brake pad front',
  partNumber: 'BP-100',
  unitCost: 20,
  sellPrice: 45,
  quantity: 4,
  category: 'Brakes',
}

const previous = (over: Partial<PreviousPart>): PreviousPart => ({
  name: 'Brake pad front',
  partNumber: 'BP-100',
  category: 'Brakes',
  unit: 'set',
  unitCost: 18,
  markupPercent: 50,
  unitPrice: 30,
  lastUsedAt: '2025-06-01T10:00:00.000Z',
  ...over,
})

describe('mergePartSuggestions', () => {
  it('keeps current stock first and marks it as inventory', () => {
    const result = mergePartSuggestions([STOCK], [])
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ id: 'inv-1', source: 'inventory' })
  })

  it('adds a previously used part that is not in stock as a history suggestion', () => {
    const result = mergePartSuggestions(
      [],
      [
        previous({
          name: 'Cabin filter',
          partNumber: 'CF-7',
          category: 'Filters',
          unitCost: 9,
          markupPercent: 40,
          unitPrice: 12.6,
        }),
      ]
    )

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: 'previous:number:cf-7',
      name: 'Cabin filter',
      partNumber: 'CF-7',
      category: 'Filters',
      unit: 'set',
      unitCost: 9,
      sellPrice: 12.6,
      markupPercent: 40,
      quantity: 0,
      source: 'history',
      lastUsedAt: '2025-06-01T10:00:00.000Z',
    })
  })

  it('keys a history row without a part number by its name', () => {
    const result = mergePartSuggestions(
      [],
      [previous({ name: 'Shop supplies', partNumber: null, unitPrice: 5 })]
    )
    expect(result[0].id).toBe('previous:name:shop supplies')
  })

  it('does not duplicate stock by name, ignoring case and surrounding spaces', () => {
    const result = mergePartSuggestions(
      [STOCK],
      [previous({ name: '  brake pad FRONT ', partNumber: 'DIFFERENT' })]
    )
    expect(result).toHaveLength(1)
    expect(result[0].source).toBe('inventory')
  })

  it('does not duplicate stock by part number under a different name', () => {
    const result = mergePartSuggestions(
      [STOCK],
      [previous({ name: 'Front pads (old name)', partNumber: ' bp-100 ' })]
    )
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Brake pad front')
  })

  it('does not repeat a history part across differently cased uses', () => {
    const result = mergePartSuggestions(
      [],
      [
        previous({ name: 'Oil filter', partNumber: 'OF-1' }),
        previous({ name: 'oil filter', partNumber: 'of-1', unitPrice: 99 }),
      ]
    )
    expect(result).toHaveLength(1)
  })

  it('skips blank history names', () => {
    expect(mergePartSuggestions([], [previous({ name: '   ', partNumber: 'X' })])).toEqual([])
  })
})
