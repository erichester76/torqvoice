/**
 * Historical parts lookup feeding the work order and quote part typeahead.
 *
 * The query has to stay scoped to the signed-in workshop, use the latest line
 * per part, and leave out rows linked to a live inventory part so stock is not
 * offered twice with stale pricing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/with-auth', () => ({
  withAuth: vi.fn(async (run: (ctx: { organizationId: string }) => Promise<unknown>) => ({
    success: true,
    data: await run({ organizationId: 'org-1' }),
  })),
}))
vi.mock('@/lib/db', () => ({
  db: { $queryRaw: vi.fn() },
}))

import { db } from '@/lib/db'
import { withAuth } from '@/lib/with-auth'
import { getPreviousPartsList } from '@/features/inventory/Actions/getPreviousPartsList'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getPreviousPartsList', () => {
  it('maps the newest historical line for the workshop', async () => {
    vi.mocked(db.$queryRaw).mockResolvedValue([
      {
        name: 'Cabin filter',
        partNumber: 'CF-7',
        category: 'Filters',
        unit: 'pcs',
        unitCost: 9.5,
        markupPercent: 40,
        unitPrice: 13.3,
        usedAt: new Date('2025-06-01T10:00:00.000Z'),
      },
      {
        name: 'Washer fluid',
        partNumber: null,
        category: null,
        unit: null,
        unitCost: 2,
        markupPercent: 0,
        unitPrice: 4,
        usedAt: null,
      },
    ])

    const result = await getPreviousPartsList()

    expect(result.success).toBe(true)
    expect(result.data).toEqual([
      {
        name: 'Cabin filter',
        partNumber: 'CF-7',
        category: 'Filters',
        unit: 'pcs',
        unitCost: 9.5,
        markupPercent: 40,
        unitPrice: 13.3,
        lastUsedAt: '2025-06-01T10:00:00.000Z',
      },
      {
        name: 'Washer fluid',
        partNumber: null,
        category: null,
        unit: null,
        unitCost: 2,
        markupPercent: 0,
        unitPrice: 4,
        lastUsedAt: null,
      },
    ])
  })

  it('runs a single org-scoped query over service and quote parts', async () => {
    vi.mocked(db.$queryRaw).mockResolvedValue([])

    await getPreviousPartsList()

    expect(db.$queryRaw).toHaveBeenCalledTimes(1)
    const sql = vi.mocked(db.$queryRaw).mock.calls[0][0] as unknown as {
      strings: string[]
      values: unknown[]
    }
    const text = sql.strings.join('?')
    expect(text).toContain('service_parts')
    expect(text).toContain('quote_parts')
    expect(text).toContain('isArchived')
    expect(text).toContain('LIMIT 500')
    expect(sql.values).toContain('org-1')
  })

  it('requires read access to inventory', async () => {
    vi.mocked(db.$queryRaw).mockResolvedValue([])
    await getPreviousPartsList()

    const options = vi.mocked(withAuth).mock.calls[0][1] as {
      requiredPermissions: { action: string; subject: string }[]
    }
    expect(options.requiredPermissions).toEqual([{ action: 'read', subject: 'inventory' }])
  })
})
