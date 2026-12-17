import 'server-only'

import { db, type TxClient } from '@/lib/db'
import type { ConversionPurchaseOrderItem } from '../Schema/purchaseOrderSchema'
import type { QuotePurchaseSuggestion } from './purchaseOrderTypes'
import { isFullyReceived, remainingQuantity } from './purchaseOrderStatus'

export type PurchaseOrderActor = { userId: string; organizationId: string }

const EPSILON = 0.0005

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** Next available PO numbers for a workshop, e.g. PO-1001, PO-1002. */
export async function nextPurchaseOrderNumbers(
  client: Pick<TxClient, 'purchaseOrder'>,
  organizationId: string,
  count: number
): Promise<string[]> {
  if (count <= 0) return []
  const rows = await client.purchaseOrder.findMany({
    where: { organizationId, poNumber: { not: null } },
    select: { poNumber: true },
  })
  let highest = 1000
  for (const row of rows) {
    const match = row.poNumber?.match(/(\d+)$/)
    if (match) highest = Math.max(highest, Number.parseInt(match[1], 10))
  }
  return Array.from({ length: count }, (_, index) => `PO-${highest + index + 1}`)
}

/** Puts an open job into Waiting on parts; completed or cancelled jobs are left alone. */
export async function moveJobToWaitingParts(
  tx: Pick<TxClient, 'serviceRecord'>,
  organizationId: string,
  serviceRecordId: string
): Promise<void> {
  await tx.serviceRecord.updateMany({
    where: {
      id: serviceRecordId,
      organizationId,
      status: { in: ['pending', 'scheduled', 'in-progress', 'waiting-parts'] },
    },
    data: {
      status: 'waiting-parts',
      customStatusId: null,
      customStatusSince: null,
    },
  })
}

/**
 * When a purchase order becomes ready, move its linked work order out of
 * Waiting on parts — but only once no other open order for that job is still
 * coming, and only while the job is still at that status.
 */
export async function maybeReleaseJobAfterReady(
  tx: Pick<TxClient, 'purchaseOrder' | 'serviceRecord'>,
  organizationId: string,
  purchaseOrderId: string,
  serviceRecordId: string | null
): Promise<boolean> {
  if (!serviceRecordId) return false
  const stillWaiting = await tx.purchaseOrder.count({
    where: {
      organizationId,
      serviceRecordId,
      id: { not: purchaseOrderId },
      status: { notIn: ['ready', 'cancelled'] },
    },
  })
  if (stillWaiting > 0) return false
  const updated = await tx.serviceRecord.updateMany({
    where: { id: serviceRecordId, organizationId, status: 'waiting-parts' },
    data: { status: 'in-progress', customStatusId: null, customStatusSince: null },
  })
  return updated.count > 0
}

/**
 * Creates one purchase order per vendor from a quote-conversion selection.
 * The caller has already validated the shape; this checks that every named
 * part and vendor belongs to the workshop and snapshots the part details.
 */
export async function createPurchaseOrdersFromSelection(
  tx: TxClient,
  actor: PurchaseOrderActor,
  args: {
    selection: ConversionPurchaseOrderItem[]
    quoteId?: string | null
    serviceRecordId: string
    serviceRecordLabel?: string | null
    moveJobToWaitingParts?: boolean
  }
): Promise<{ id: string; poNumber: string | null }[]> {
  const selection = args.selection.filter((item) => item.quantity > 0)
  if (selection.length === 0) return []

  const partIds = [...new Set(selection.map((item) => item.inventoryPartId))]
  const parts = await tx.inventoryPart.findMany({
    where: { organizationId: actor.organizationId, id: { in: partIds } },
    select: { id: true, name: true, partNumber: true, unit: true, unitCost: true },
  })
  if (parts.length !== partIds.length) throw new Error('Part not found')
  const partById = new Map(parts.map((part) => [part.id, part]))

  const vendorIds = [
    ...new Set(selection.map((item) => item.vendorId).filter((id): id is string => !!id)),
  ]
  if (vendorIds.length > 0) {
    const vendors = await tx.vendor.findMany({
      where: { organizationId: actor.organizationId, id: { in: vendorIds } },
      select: { id: true },
    })
    if (vendors.length !== vendorIds.length) throw new Error('Vendor not found')
  }

  // One order per vendor; unpriced/unassigned items share one unassigned order.
  const groups = new Map<string, { vendorId: string | null; items: Map<string, number> }>()
  for (const item of selection) {
    const vendorId = item.vendorId || null
    const key = vendorId ?? '__none__'
    let group = groups.get(key)
    if (!group) {
      group = { vendorId, items: new Map() }
      groups.set(key, group)
    }
    group.items.set(
      item.inventoryPartId,
      round3((group.items.get(item.inventoryPartId) ?? 0) + item.quantity)
    )
  }

  const numbers = await nextPurchaseOrderNumbers(tx, actor.organizationId, groups.size)
  const created: { id: string; poNumber: string | null }[] = []
  let index = 0
  for (const group of groups.values()) {
    const poNumber = numbers[index++]
    const order = await tx.purchaseOrder.create({
      data: {
        poNumber,
        status: 'ordered',
        vendorId: group.vendorId,
        serviceRecordId: args.serviceRecordId,
        serviceRecordLabel: args.serviceRecordLabel ?? null,
        quoteId: args.quoteId ?? null,
        userId: actor.userId,
        organizationId: actor.organizationId,
        items: {
          create: [...group.items.entries()].map(([inventoryPartId, quantity], sortOrder) => {
            const part = partById.get(inventoryPartId)
            if (!part) throw new Error('Part not found')
            return {
              inventoryPartId,
              name: part.name,
              partNumber: part.partNumber,
              unit: part.unit,
              quantity,
              unitCost: part.unitCost,
              sortOrder,
            }
          }),
        },
      },
      select: { id: true, poNumber: true },
    })
    created.push(order)
  }

  if (created.length > 0 && args.moveJobToWaitingParts !== false) {
    await moveJobToWaitingParts(tx, actor.organizationId, args.serviceRecordId)
  }
  return created
}

/**
 * Adds received quantities to stock and the ledger. The order and item are
 * assumed to have been loaded and scoped to the workshop by the caller.
 */
export async function receiveItemsInTransaction(
  tx: TxClient,
  actor: PurchaseOrderActor,
  order: { id: string; status: string; poNumber: string | null; serviceRecordId: string | null },
  items: {
    id: string
    name: string
    quantity: number
    receivedQuantity: number
    inventoryPartId: string | null
  }[],
  requests: { itemId: string; quantity: number }[],
  note?: string | null
): Promise<{
  status: string
  jobReleased: boolean
}> {
  if (order.status === 'cancelled') throw new Error('This purchase order is cancelled')

  const requested = new Map<string, number>()
  for (const request of requests) {
    requested.set(request.itemId, round3((requested.get(request.itemId) ?? 0) + request.quantity))
  }

  const itemById = new Map(items.map((item) => [item.id, item]))
  for (const [itemId, quantity] of requested) {
    const item = itemById.get(itemId)
    if (!item) throw new Error('Purchase order item not found')
    if (quantity <= 0) throw new Error('Quantity must be greater than 0')
    const left = remainingQuantity(item.quantity, item.receivedQuantity)
    if (quantity > left + EPSILON) throw new Error('Quantity exceeds what is still expected')
    if (!item.inventoryPartId) throw new Error('This item is not linked to an inventory part')
  }

  for (const [itemId, quantity] of requested) {
    const item = itemById.get(itemId)
    if (!item?.inventoryPartId) continue

    const updated = await tx.$queryRaw<{ quantity: number }[]>`
      UPDATE "public"."inventory_parts"
      SET "quantity" = "quantity" + ${quantity}, "updatedAt" = NOW()
      WHERE "id" = ${item.inventoryPartId}
        AND "organizationId" = ${actor.organizationId}
        AND "trackStock" = true
      RETURNING "quantity"
    `
    if (updated.length === 0) throw new Error('Stock item not found or does not track stock')

    await tx.stockMovement.create({
      data: {
        inventoryPartId: item.inventoryPartId,
        organizationId: actor.organizationId,
        delta: quantity,
        quantityAfter: Number(updated[0].quantity),
        reason: 'purchase_order_received',
        note: note || `Received on purchase order ${order.poNumber ?? order.id}`,
        purchaseOrderId: order.id,
        userId: actor.userId,
      },
    })

    await tx.purchaseOrderItem.update({
      where: { id: itemId },
      data: { receivedQuantity: round3(item.receivedQuantity + quantity) },
    })
  }

  const refreshed = await tx.purchaseOrderItem.findMany({
    where: { purchaseOrderId: order.id },
    select: { quantity: true, receivedQuantity: true },
  })
  const allReceived = refreshed.length > 0 && refreshed.every(isFullyReceived)
  let status = order.status
  let jobReleased = false
  if (allReceived) {
    if (status !== 'ready') {
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: 'ready', receivedAt: new Date() },
      })
      status = 'ready'
    }
    jobReleased = await maybeReleaseJobAfterReady(
      tx,
      actor.organizationId,
      order.id,
      order.serviceRecordId
    )
  }
  return { status, jobReleased }
}

/** Read-only shortage suggestions for a quote being converted. */
export async function quoteShortageSuggestions(organizationId: string, quoteId: string) {
  const quote = await db.quote.findFirst({
    where: { id: quoteId, organizationId },
    select: {
      id: true,
      partItems: {
        where: { excluded: false, inventoryPartId: { not: null } },
        select: { inventoryPartId: true, quantity: true },
      },
    },
  })
  if (!quote) throw new Error('Quote not found')

  const requested = new Map<string, number>()
  for (const line of quote.partItems) {
    if (!line.inventoryPartId) continue
    requested.set(
      line.inventoryPartId,
      round3((requested.get(line.inventoryPartId) ?? 0) + line.quantity)
    )
  }
  if (requested.size === 0) return []

  const parts = await db.inventoryPart.findMany({
    where: { organizationId, id: { in: [...requested.keys()] } },
    select: {
      id: true,
      name: true,
      partNumber: true,
      unit: true,
      quantity: true,
      trackStock: true,
      unitCost: true,
      vendorId: true,
      vendor: { select: { id: true, name: true } },
    },
  })

  const suggestions: QuotePurchaseSuggestion[] = []
  for (const part of parts) {
    if (part.trackStock === false) continue
    const want = requested.get(part.id) ?? 0
    const available = Math.max(0, part.quantity)
    const shortage = round3(want - available)
    if (shortage <= 0) continue
    suggestions.push({
      inventoryPartId: part.id,
      name: part.name,
      partNumber: part.partNumber,
      unit: part.unit,
      requestedQuantity: want,
      availableQuantity: available,
      shortage,
      unitCost: part.unitCost,
      vendorId: part.vendorId,
      vendorName: part.vendor?.name ?? null,
    })
  }
  suggestions.sort((a, b) => a.name.localeCompare(b.name))
  return suggestions
}
