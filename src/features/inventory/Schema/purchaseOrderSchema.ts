import { z } from 'zod'
import { MAX_PART_TAGS } from '../Lib/partTags'

const quantity = z.coerce.number().positive('Quantity must be greater than 0').max(1_000_000)
const money = z.coerce.number().min(0).max(1_000_000_000)

export const conversionPurchaseOrderItemSchema = z.object({
  inventoryPartId: z.string().min(1),
  vendorId: z.string().optional().nullable(),
  quantity,
  unitCost: money.optional(),
})

export const conversionPurchaseOrdersSchema = z
  .array(conversionPurchaseOrderItemSchema)
  .max(MAX_PART_TAGS * 50)
  .optional()

export const purchaseOrderItemSchema = z.object({
  inventoryPartId: z.string().min(1),
  quantity,
})

export const createPurchaseOrderSchema = z.object({
  vendorId: z.string().optional().nullable(),
  serviceRecordId: z.string().optional().nullable(),
  notes: z.string().max(2000).optional(),
  items: z.array(purchaseOrderItemSchema).min(1).max(200),
})

export const updatePurchaseOrderSchema = z.object({
  id: z.string().min(1),
  vendorId: z.string().optional().nullable(),
  notes: z.string().max(2000).optional(),
})

export const updatePurchaseOrderStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['ordered', 'waiting_parts', 'ready']),
})

export const receivePurchaseOrderItemsSchema = z.object({
  purchaseOrderId: z.string().min(1),
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        quantity,
      })
    )
    .min(1)
    .max(200),
})

export type ConversionPurchaseOrderItem = z.infer<typeof conversionPurchaseOrderItemSchema>
