/**
 * @vitest-environment node
 *
 * Converting a quote with a confirmed shortage creates one purchase order per
 * vendor (or one unassigned order), links them to the new work order, and
 * puts that job into Waiting on parts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/equipment/Lib/equipmentWorkOn.server', () => ({
  copyQuoteEquipmentToJob: vi.fn(),
}))
vi.mock('@/lib/cached-session', () => ({
  getCachedSession: vi.fn(),
  getCachedMembership: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/invoice-utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/invoice-utils')>()),
  resolveInvoicePrefix: vi.fn((p: string) => p),
}))

vi.mock('@/lib/db', () => ({
  db: {
    $queryRaw: async () => [],
    user: { findUnique: vi.fn() },
    appSetting: { findMany: vi.fn() },
    quote: { findFirst: vi.fn() },
    vehicle: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
    serviceRecord: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { getCachedSession, getCachedMembership } from '@/lib/cached-session'
import { db } from '@/lib/db'
import { convertQuoteToServiceRecord } from '@/features/quotes/Actions/quoteActions'

const ORG = 'org-1'
const USER_ID = 'user-1'
const VEHICLE_ID = 'veh-1'
const QUOTE_ID = 'quote-1'
const PARTS = {
  'inv-1': { id: 'inv-1', name: 'Brake pad', partNumber: 'BP-1', unit: 'pcs', unitCost: 20 },
  'inv-2': { id: 'inv-2', name: 'Rotor', partNumber: 'RT-1', unit: 'pcs', unitCost: 40 },
  'inv-3': { id: 'inv-3', name: 'Wiper blade', partNumber: 'WB-1', unit: 'pcs', unitCost: 8 },
}

function setupAuth() {
  vi.mocked(getCachedSession).mockResolvedValue({
    user: { id: USER_ID, email: 'user@example.com' },
  } as never)
  vi.mocked(getCachedMembership).mockResolvedValue({
    organizationId: ORG,
    role: 'owner',
    roleId: null,
    customRole: null,
  } as never)
  vi.mocked(db.user.findUnique).mockResolvedValue({ isSuperAdmin: false } as never)
}

function setupConversion() {
  vi.mocked(db.quote.findFirst).mockResolvedValue({
    id: QUOTE_ID,
    quoteNumber: 'Q-1',
    title: 'Brake job',
    description: null,
    subtotal: 100,
    taxRate: 0,
    taxAmount: 0,
    taxInclusive: false,
    totalAmount: 100,
    discountType: null,
    discountValue: 0,
    discountAmount: 0,
    partItems: [],
    laborItems: [],
    attachments: [],
  } as never)
  vi.mocked(db.vehicle.findFirst).mockResolvedValue({ id: VEHICLE_ID } as never)
  vi.mocked(db.appSetting.findMany).mockResolvedValue([] as never)
  vi.mocked(db.organization.findUnique).mockResolvedValue({ name: 'Shop' } as never)
  vi.mocked(db.serviceRecord.findFirst).mockResolvedValue(null as never)

  const purchaseOrderCreate = vi.fn(
    async ({ data }: { data: { poNumber: string; items?: { create: unknown[] } } }) => ({
      id: `po-${data.poNumber}`,
      poNumber: data.poNumber,
    })
  )
  const serviceRecordUpdateMany = vi.fn(async () => ({ count: 1 }))
  const purchaseOrderFindMany = vi.fn(async () => [])

  ;(db.$transaction as unknown as { mockImplementation: (fn: unknown) => void }).mockImplementation(
    async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        serviceRecord: {
          create: vi.fn().mockResolvedValue({
            id: 'sr-1',
            title: 'Brake job',
            invoiceNumber: '1001',
            vehicleId: VEHICLE_ID,
          }),
          updateMany: serviceRecordUpdateMany,
        },
        servicePart: { createMany: vi.fn() },
        serviceLabor: { createMany: vi.fn() },
        serviceAttachment: { createMany: vi.fn() },
        quote: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        stockMovement: { createMany: vi.fn() },
        $queryRaw: vi.fn().mockResolvedValue([{ quantity: 7 }]),
        inventoryPart: { findMany: vi.fn(async () => Object.values(PARTS)) },
        vendor: { findMany: vi.fn(async () => [{ id: 'v1' }, { id: 'v2' }]) },
        purchaseOrder: { findMany: purchaseOrderFindMany, create: purchaseOrderCreate },
      })
  )

  return { purchaseOrderCreate, purchaseOrderFindMany, serviceRecordUpdateMany }
}

beforeEach(() => {
  vi.clearAllMocks()
  setupAuth()
})

describe('converting a quote with purchase order selections', () => {
  it('groups selected lines by vendor, snapshots parts, and marks the job waiting on parts', async () => {
    const { purchaseOrderCreate, serviceRecordUpdateMany } = setupConversion()

    const result = await convertQuoteToServiceRecord(QUOTE_ID, VEHICLE_ID, [
      { inventoryPartId: 'inv-1', vendorId: 'v1', quantity: 1, unitCost: 20 },
      { inventoryPartId: 'inv-1', vendorId: 'v1', quantity: 1, unitCost: 20 },
      { inventoryPartId: 'inv-2', vendorId: 'v2', quantity: 2, unitCost: 40 },
      { inventoryPartId: 'inv-3', vendorId: null, quantity: 1, unitCost: 8 },
    ])

    expect(result.success).toBe(true)
    expect(purchaseOrderCreate).toHaveBeenCalledTimes(3)
    const [first, second, third] = purchaseOrderCreate.mock.calls.map(
      (call) => call[0].data
    ) as Array<{
      poNumber: string
      status: string
      vendorId: string | null
      serviceRecordId: string
      serviceRecordLabel: string
      quoteId: string
      organizationId: string
      items: { create: Record<string, unknown>[] }
    }>
    expect(first).toMatchObject({
      poNumber: 'PO-1001',
      status: 'ordered',
      vendorId: 'v1',
      serviceRecordId: 'sr-1',
      serviceRecordLabel: '1001',
      quoteId: QUOTE_ID,
      organizationId: ORG,
    })
    expect(first.items.create).toEqual([
      expect.objectContaining({
        inventoryPartId: 'inv-1',
        name: 'Brake pad',
        partNumber: 'BP-1',
        unit: 'pcs',
        quantity: 2,
        unitCost: 20,
      }),
    ])
    expect(second).toMatchObject({ poNumber: 'PO-1002', vendorId: 'v2' })
    expect(second.items.create[0]).toMatchObject({ inventoryPartId: 'inv-2', quantity: 2 })
    expect(third).toMatchObject({ poNumber: 'PO-1003', vendorId: null })
    expect(serviceRecordUpdateMany).toHaveBeenCalledWith({
      where: {
        id: 'sr-1',
        organizationId: ORG,
        status: { in: ['pending', 'scheduled', 'in-progress', 'waiting-parts'] },
      },
      data: { status: 'waiting-parts', customStatusId: null, customStatusSince: null },
    })
  })

  it('creates no purchase orders and leaves the job status alone without selections', async () => {
    const { purchaseOrderCreate, serviceRecordUpdateMany } = setupConversion()
    const result = await convertQuoteToServiceRecord(QUOTE_ID, VEHICLE_ID)
    expect(result.success).toBe(true)
    expect(purchaseOrderCreate).not.toHaveBeenCalled()
    expect(serviceRecordUpdateMany).not.toHaveBeenCalled()
  })

  it('rejects malformed selection quantities before converting', async () => {
    setupConversion()
    const result = await convertQuoteToServiceRecord(QUOTE_ID, VEHICLE_ID, [
      { inventoryPartId: 'inv-1', vendorId: 'v1', quantity: 0 },
    ])
    expect(result.success).toBe(false)
    expect(db.$transaction).not.toHaveBeenCalled()
  })
})
