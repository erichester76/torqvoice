/**
 * The statuses a purchase order moves through. Stored verbatim in
 * PurchaseOrder.status, so treat them as a data contract.
 */
export const PURCHASE_ORDER_STATUSES = ['ordered', 'waiting_parts', 'ready', 'cancelled'] as const
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number]

export const MANUAL_PURCHASE_ORDER_STATUSES = ['ordered', 'waiting_parts', 'ready'] as const

export function isPurchaseOrderStatus(value: unknown): value is PurchaseOrderStatus {
  return typeof value === 'string' && (PURCHASE_ORDER_STATUSES as readonly string[]).includes(value)
}

/** Quantity a line still expects, clamped at zero for float noise. */
export function remainingQuantity(quantity: number, receivedQuantity: number): number {
  const left = Math.round((quantity - receivedQuantity) * 1000) / 1000
  return left > 0 ? left : 0
}

export function isFullyReceived(item: { quantity: number; receivedQuantity: number }): boolean {
  return remainingQuantity(item.quantity, item.receivedQuantity) <= 0
}
