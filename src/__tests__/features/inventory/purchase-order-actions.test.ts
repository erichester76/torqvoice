/**
 * @vitest-environment node
 *
 * Purchase orders: what the quote-shortage check suggests, how receiving
 * moves stock into the ledger, and how the order and its work order move
 * from Waiting on parts to ready.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  organizationId: 'org-1',
  userId: 'user-1',
  permissions: [] as unknown[],
}))

vi.mock('@/lib/with-auth', () => ({
  withAuth: async (
    run: (ctx: { organizationId: string; userId: string }) => Promise<unknown>,
    options?: { requiredPermissions?: unknown[] }
  ) => {
    auth.permissions = options?.requiredPermissions ?? []
    try {
      return {
        success: true,
        data: await run({ organizationId: auth.organizationId, userId: auth.userId }),
      }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/inventory/Lib/onInventoryChanged', () => ({
  onInventoryChanged: vi.fn(async () => undefined),
}))

const db = vi.hoisted(() => ({
  quote: { findFirst: vi.fn() },
  inventoryPart: { findMany: vi.fn() },
  vendor: { findFirst: vi.fn(), findMany: vi.fn() },
  purchaseOrder: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  purchaseOrderItem: { update: vi.fn(), findMany: vi.fn(), createMany: vi.fn() },
  serviceRecord: { updateMany: vi.fn(), findFirst: vi.fn() },
  stockMovement: { create: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db }))

import {
  cancelPurchaseOrder,
  getQuotePurchaseSuggestions,
  receivePurchaseOrderItems,
  updatePurchaseOrderStatus,
} from '@/features/inventory/Actions/purchaseOrderActions'

beforeEach(() => {
  vi.clearAllMocks()
  auth.organizationId = 'org-1'
  db.quote.findFirst.mockResolvedValue({ id: 'q1', partItems: [] })
  db.inventoryPart.findMany.mockResolvedValue([])
})

describe('quote purchase suggestions', () => {
  it('aggregates linked lines and reports only the shortfall', async () => {
    db.quote.findFirst.mockResolvedValue({
      id: 'q1',
      partItems: [
        { inventoryPartId: 'p1', quantity: 2 },
        { inventoryPartId: 'p1', quantity: 2 },
        { inventoryPartId: 'p2', quantity: 1 },
        { inventoryPartId: 'p3', quantity: 2 },
        { inventoryPartId: null, quantity: 1 },
      ],
    })
    db.inventoryPart.findMany.mockResolvedValue([
      {
        id: 'p1',
        name: 'Brake pad',
        partNumber: 'BP-1',
        unit: 'pcs',
        quantity: 1,
        trackStock: true,
        unitCost: 20,
        vendorId: 'v1',
        vendor: { id: 'v1', name: 'Mekonomen' },
      },
      {
        id: 'p2',
        name: 'Consumables fee',
        partNumber: null,
        unit: null,
        quantity: 0,
        trackStock: false,
        unitCost: 5,
        vendorId: null,
        vendor: null,
      },
      {
        id: 'p3',
        name: 'Wiper blade',
        partNumber: 'WB-1',
        unit: 'pcs',
        quantity: 2,
        trackStock: true,
        unitCost: 8,
        vendorId: null,
        vendor: null,
      },
    ])

    const result = await getQuotePurchaseSuggestions('q1')
    expect(result.success).toBe(true)
    expect(result.data).toEqual([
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
    ])
    expect(db.quote.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'q1', organizationId: 'org-1' } })
    )
    expect(auth.permissions).toEqual([
      { action: 'read', subject: 'quotes' },
      { action: 'read', subject: 'inventory' },
    ])
  })

  it('suggests nothing when stock covers every linked part', async () => {
    db.quote.findFirst.mockResolvedValue({
      id: 'q1',
      partItems: [{ inventoryPartId: 'p1', quantity: 2 }],
    })
    db.inventoryPart.findMany.mockResolvedValue([
      {
        id: 'p1',
        name: 'Brake pad',
        partNumber: 'BP-1',
        unit: 'pcs',
        quantity: 5,
        trackStock: true,
        unitCost: 20,
        vendorId: null,
        vendor: null,
      },
    ])
    const result = await getQuotePurchaseSuggestions('q1')
    expect(result.success).toBe(true)
    expect(result.data).toEqual([])
  })
})

function setupOrder(
  initial: { status?: string; quantity?: number; received?: number; otherOpen?: number } = {}
) {
  const state = {
    status: initial.status ?? 'ordered',
    quantity: initial.quantity ?? 5,
    received: initial.received ?? 0,
    otherOpen: initial.otherOpen ?? 0,
  }
  const tx = {
    $queryRaw: vi.fn(async () => [{ quantity: 10 + state.received }]),
    stockMovement: { create: vi.fn(async () => ({ id: 'sm1' })) },
    purchaseOrderItem: {
      update: vi.fn(async ({ data }: { data: { receivedQuantity: number } }) => {
        state.received = data.receivedQuantity
        return {}
      }),
      findMany: vi.fn(async () => [{ quantity: state.quantity, receivedQuantity: state.received }]),
      createMany: vi.fn(),
    },
    purchaseOrder: {
      findFirst: vi.fn(async () => ({
        id: 'po1',
        poNumber: 'PO-1001',
        status: state.status,
        serviceRecordId: 'sr1',
        organizationId: 'org-1',
        items: [
          {
            id: 'i1',
            name: 'Brake pad',
            quantity: state.quantity,
            receivedQuantity: state.received,
            inventoryPartId: 'p1',
          },
        ],
      })),
      update: vi.fn(async ({ data }: { data: { status?: string } }) => {
        if (data.status) state.status = data.status
        return {}
      }),
      updateMany: vi.fn(async ({ data }: { data: { status?: string } }) => {
        if (data.status) state.status = data.status
        return { count: 1 }
      }),
      count: vi.fn(async () => state.otherOpen),
      findMany: vi.fn(async () => []),
    },
    serviceRecord: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findFirst: vi.fn(async () => ({ id: 'sr1', title: 'Brake job', invoiceNumber: '1001' })),
    },
  }
  db.$transaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx))
  return { tx, state }
}

describe('receiving purchase order stock', () => {
  it('partially receiving adds stock and a ledger row, keeping the order open', async () => {
    const { tx } = setupOrder({ quantity: 5, received: 0 })
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 2 }],
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ status: 'ordered', poNumber: 'PO-1001' })
    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        inventoryPartId: 'p1',
        delta: 2,
        reason: 'purchase_order_received',
        purchaseOrderId: 'po1',
        userId: 'user-1',
        organizationId: 'org-1',
      }),
    })
    expect(tx.purchaseOrderItem.update).toHaveBeenCalledWith({
      where: { id: 'i1' },
      data: { receivedQuantity: 2 },
    })
    expect(tx.purchaseOrder.update).not.toHaveBeenCalled()
    expect(tx.serviceRecord.updateMany).not.toHaveBeenCalled()
  })

  it('marks the order ready when every item is received, and releases the linked job', async () => {
    const { tx } = setupOrder({ quantity: 5, received: 0 })
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 5 }],
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ status: 'ready', jobReleased: true })
    expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 'po1' },
      data: expect.objectContaining({ status: 'ready', receivedAt: expect.any(Date) }),
    })
    expect(tx.serviceRecord.updateMany).toHaveBeenCalledWith({
      where: { id: 'sr1', organizationId: 'org-1', status: 'waiting-parts' },
      data: { status: 'in-progress', customStatusId: null, customStatusSince: null },
    })
  })

  it('keeps the job waiting when another open order for it is not ready', async () => {
    const { tx } = setupOrder({ quantity: 2, received: 0, otherOpen: 1 })
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 2 }],
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ status: 'ready', jobReleased: false })
    expect(tx.serviceRecord.updateMany).not.toHaveBeenCalled()
  })

  it('refuses receiving more than the remaining quantity', async () => {
    const { tx } = setupOrder({ quantity: 5, received: 0 })
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 6 }],
    })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/exceeds/i)
    expect(tx.stockMovement.create).not.toHaveBeenCalled()
  })

  it('refuses any receipt on a cancelled order', async () => {
    const { tx } = setupOrder({ status: 'cancelled' })
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 1 }],
    })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/cancelled/i)
    expect(tx.stockMovement.create).not.toHaveBeenCalled()
  })
})

describe('purchase order status transitions', () => {
  it('manually marks ready and releases a linked waiting job', async () => {
    const { tx } = setupOrder({ status: 'waiting_parts' })
    const result = await updatePurchaseOrderStatus({ id: 'po1', status: 'ready' })
    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ status: 'ready', jobReleased: true })
    expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 'po1' },
      data: expect.objectContaining({ status: 'ready' }),
    })
    expect(tx.serviceRecord.updateMany).toHaveBeenCalled()
  })

  it('moves between ordered and waiting on parts without touching stock', async () => {
    const { tx } = setupOrder({ status: 'ordered' })
    const result = await updatePurchaseOrderStatus({ id: 'po1', status: 'waiting_parts' })
    expect(result.success).toBe(true)
    expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 'po1' },
      data: { status: 'waiting_parts' },
    })
    expect(tx.serviceRecord.updateMany).not.toHaveBeenCalled()
  })

  it('cancelling sets the order cancelled and further receipts are refused', async () => {
    const { tx, state } = setupOrder({ status: 'ordered' })
    db.purchaseOrder.findFirst.mockResolvedValue({
      id: 'po1',
      poNumber: 'PO-1001',
      status: 'ordered',
    })
    db.purchaseOrder.updateMany.mockResolvedValue({ count: 1 })
    const result = await cancelPurchaseOrder('po1')
    expect(result.success).toBe(true)
    expect(db.purchaseOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'po1', organizationId: 'org-1' },
      data: { status: 'cancelled' },
    })

    state.status = 'cancelled'
    const received = await receivePurchaseOrderItems({
      purchaseOrderId: 'po1',
      items: [{ itemId: 'i1', quantity: 1 }],
    })
    expect(received.success).toBe(false)
    expect(received.error).toMatch(/cancelled/i)
  })
})
