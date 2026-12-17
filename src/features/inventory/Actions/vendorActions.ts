'use server'

import { db } from '@/lib/db'
import { PermissionAction, PermissionSubject } from '@/lib/permissions'
import { withAuth } from '@/lib/with-auth'
import { createVendorSchema, updateVendorSchema } from '../Schema/vendorSchema'
import { revalidatePath } from 'next/cache'

export async function getVendors(options: { includeArchived?: boolean } = {}) {
  return withAuth(
    async ({ organizationId }) => {
      return db.vendor.findMany({
        where: {
          organizationId,
          ...(options.includeArchived ? {} : { isArchived: false }),
        },
        orderBy: [{ isArchived: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          contactName: true,
          phone: true,
          email: true,
          address: true,
          website: true,
          notes: true,
          isArchived: true,
          _count: { select: { parts: true, purchaseOrders: true } },
        },
      })
    },
    {
      requiredPermissions: [
        { action: PermissionAction.READ, subject: PermissionSubject.INVENTORY },
      ],
    }
  )
}

export async function createVendor(input: unknown) {
  return withAuth(
    async ({ organizationId }) => {
      const data = createVendorSchema.parse(input)
      const vendor = await db.vendor.create({
        data: {
          name: data.name,
          contactName: data.contactName || null,
          phone: data.phone || null,
          email: data.email || null,
          address: data.address || null,
          website: data.website || null,
          notes: data.notes || null,
          organizationId,
        },
      })
      revalidatePath('/inventory', 'layout')
      return vendor
    },
    {
      requiredPermissions: [
        { action: PermissionAction.CREATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'vendor.create',
        entity: 'Vendor',
        entityId: result.id,
        details: { key: 'vendor_create', params: { name: result.name } },
        metadata: { vendorId: result.id },
      }),
    }
  )
}

export async function updateVendor(input: unknown) {
  return withAuth(
    async ({ organizationId }) => {
      const data = updateVendorSchema.parse(input)
      const result = await db.vendor.updateMany({
        where: { id: data.id, organizationId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.contactName !== undefined ? { contactName: data.contactName || null } : {}),
          ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
          ...(data.email !== undefined ? { email: data.email || null } : {}),
          ...(data.address !== undefined ? { address: data.address || null } : {}),
          ...(data.website !== undefined ? { website: data.website || null } : {}),
          ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
          ...(data.isArchived !== undefined ? { isArchived: data.isArchived } : {}),
        },
      })
      if (result.count === 0) throw new Error('Vendor not found')
      revalidatePath('/inventory', 'layout')
      return { id: data.id }
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'vendor.update',
        entity: 'Vendor',
        entityId: result.id,
        details: { key: 'vendor_update', params: { id: result.id } },
        metadata: { vendorId: result.id },
      }),
    }
  )
}

export async function deleteVendor(id: string) {
  return withAuth(
    async ({ organizationId }) => {
      const vendor = await db.vendor.findFirst({
        where: { id, organizationId },
        select: {
          id: true,
          name: true,
          _count: { select: { parts: true, purchaseOrders: true } },
        },
      })
      if (!vendor) throw new Error('Vendor not found')
      if (vendor._count.parts > 0 || vendor._count.purchaseOrders > 0) {
        throw new Error('Vendor is in use. Archive it instead.')
      }
      await db.vendor.deleteMany({ where: { id, organizationId } })
      revalidatePath('/inventory', 'layout')
      return { id: vendor.id, name: vendor.name }
    },
    {
      requiredPermissions: [
        { action: PermissionAction.DELETE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'vendor.delete',
        entity: 'Vendor',
        entityId: result.id,
        details: { key: 'vendor_delete', params: { name: result.name } },
        metadata: { vendorId: result.id },
      }),
    }
  )
}
