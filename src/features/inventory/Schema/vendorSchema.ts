import { z } from 'zod'
import { supplierUrlSchema } from '../Lib/supplierUrl'

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(''))

export const vendorInputSchema = z.object({
  name: z.string().trim().min(1, 'Vendor name is required').max(200),
  contactName: optionalText(200),
  phone: optionalText(60),
  email: z.union([z.string().trim().email('Invalid email'), z.literal('')]).optional(),
  address: optionalText(500),
  website: z.union([supplierUrlSchema, z.literal('')]).optional(),
  notes: optionalText(2000),
})

export const createVendorSchema = vendorInputSchema

export const updateVendorSchema = vendorInputSchema.partial().extend({
  id: z.string().min(1),
  isArchived: z.boolean().optional(),
})

export type VendorInput = z.infer<typeof vendorInputSchema>
