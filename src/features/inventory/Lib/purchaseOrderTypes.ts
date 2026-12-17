/** A part on a quote whose stock on hand cannot cover the quoted quantity. */
export interface QuotePurchaseSuggestion {
  inventoryPartId: string
  name: string
  partNumber: string | null
  unit: string | null
  requestedQuantity: number
  availableQuantity: number
  shortage: number
  unitCost: number
  vendorId: string | null
  vendorName: string | null
}

/** One line chosen in the conversion review to put on a purchase order. */
export interface ConversionPurchaseItem {
  inventoryPartId: string
  vendorId: string | null
  quantity: number
  unitCost?: number
}
