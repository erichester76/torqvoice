'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { PermissionAction, PermissionSubject } from '@/lib/permissions'
import { withAuth } from '@/lib/with-auth'
import {
  createPurchaseOrderSchema,
  receivePurchaseOrderItemsSchema,
  updatePurchaseOrderSchema,
  updatePurchaseOrderStatusSchema,
} from '../Schema/purchaseOrderSchema'
import { keepRecordLabel } from '../Lib/purchaseOrderLabels'
import { maybeReleaseJobAfterReady, quoteShortageSuggestions } from '../Lib/purchaseOrders.server'
import { onInventoryChanged } from '../Lib/onInventoryChanged'
import { nextPurchaseOrderNumbers, receiveItemsInTransaction } from '../Lib/purchaseOrders.server'

function revalidatePurchaseOrders() {
  revalidatePath('/inventory', 'layout')
  revalidatePath('/work-orders')
  revalidatePath('/')
}

export async function getPurchaseOrders(params: { status?: string; vendorId?: string } = {}) {
  return withAuth(
    async ({ organizationId }) => {
      const status =
        params.status && params.status !== 'all' && params.status !== 'open'
          ? params.status
          : undefined
      const where = {
        organizationId,
        ...(status ? { status } : {}),
        ...(params.status === 'open' ? { status: { in: ['ordered', 'waiting_parts'] } } : {}),
        ...(params.vendorId ? { vendorId: params.vendorId } : {}),
      }
      const orders = await db.purchaseOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 200,
        include: {
          vendor: { select: { id: true, name: true } },
          serviceRecord: {
            select: {
              id: true,
              title: true,
              invoiceNumber: true,
              vehicleId: true,
              vehicle: { select: { make: true, model: true, licensePlate: true } },
            },
          },
          items: {
            select: { quantity: true, receivedQuantity: true, unitCost: true },
          },
        },
      })
      return orders.map((order) => ({
        id: order.id,
        poNumber: order.poNumber,
        status: order.status,
        notes: order.notes,
        expectedAt: order.expectedAt?.toISOString() ?? null,
        orderedAt: order.orderedAt.toISOString(),
        receivedAt: order.receivedAt?.toISOString() ?? null,
        createdAt: order.createdAt.toISOString(),
        vendor: order.vendor,
        serviceRecord: order.serviceRecord
          ? {
              id: order.serviceRecord.id,
              title: order.serviceRecord.title,
              invoiceNumber: order.serviceRecord.invoiceNumber,
              vehicleId: order.serviceRecord.vehicleId,
              vehicle: order.serviceRecord.vehicle,
            }
          : null,
        itemCount: order.items.length,
        totalQuantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
        receivedQuantity: order.items.reduce((sum, item) => sum + item.receivedQuantity, 0),
        totalCost: order.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0),
      }))
    },
    {
      requiredPermissions: [
        { action: PermissionAction.READ, subject: PermissionSubject.INVENTORY },
      ],
    }
  )
}

export async function getPurchaseOrder(id: string) {
  return withAuth(
    async ({ organizationId }) => {
      const order = await db.purchaseOrder.findFirst({
        where: { id, organizationId },
        include: {
          vendor: true,
          serviceRecord: {
            select: {
              id: true,
              title: true,
              invoiceNumber: true,
              vehicleId: true,
              status: true,
              vehicle: { select: { make: true, model: true, licensePlate: true } },
            },
          },
          items: {
            orderBy: { sortOrder: 'asc' },
            include: {
              inventoryPart: {
                select: { id: true, name: true, partNumber: true, quantity: true, unit: true },
              },
            },
          },
        },
      })
      return order
    },
    {
      requiredPermissions: [
        { action: PermissionAction.READ, subject: PermissionSubject.INVENTORY },
      ],
    }
  )
}

export async function getQuotePurchaseSuggestions(quoteId: string) {
  return withAuth(async ({ organizationId }) => quoteShortageSuggestions(organizationId, quoteId), {
    requiredPermissions: [
      { action: PermissionAction.READ, subject: PermissionSubject.QUOTES },
      { action: PermissionAction.READ, subject: PermissionSubject.INVENTORY },
    ],
  })
}

export async function createPurchaseOrder(input: unknown) {
  return withAuth(
    async ({ userId, organizationId }) => {
      const data = createPurchaseOrderSchema.parse(input)
      const partIds = [...new Set(data.items.map((item) => item.inventoryPartId))]
      const parts = await db.inventoryPart.findMany({
        where: { organizationId, id: { in: partIds } },
        select: { id: true, name: true, partNumber: true, unit: true, unitCost: true },
      })
      if (parts.length !== partIds.length) throw new Error('Part not found')
      const partById = new Map(parts.map((part) => [part.id, part]))

      const vendorId = data.vendorId || null
      if (vendorId) {
        const vendor = await db.vendor.findFirst({
          where: { id: vendorId, organizationId },
          select: { id: true },
        })
        if (!vendor) throw new Error('Vendor not found')
      }
      const serviceRecordId = data.serviceRecordId || null
      let serviceRecordLabel: string | null = null
      if (serviceRecordId) {
        const record = await db.serviceRecord.findFirst({
          where: { id: serviceRecordId, organizationId },
          select: { id: true, title: true, invoiceNumber: true },
        })
        if (!record) throw new Error('Work order not found')
        serviceRecordLabel = keepRecordLabel(record)
      }

      const order = await db.$transaction(async (tx) => {
        const [poNumber] = await nextPurchaseOrderNumbers(tx, organizationId, 1)
        return tx.purchaseOrder.create({
          data: {
            poNumber,
            status: 'ordered',
            vendorId,
            serviceRecordId,
            serviceRecordLabel,
            notes: data.notes || null,
            userId,
            organizationId,
            items: {
              create: data.items.map((item, sortOrder) => {
                const part = partById.get(item.inventoryPartId)
                if (!part) throw new Error('Part not found')
                return {
                  inventoryPartId: item.inventoryPartId,
                  name: part.name,
                  partNumber: part.partNumber,
                  unit: part.unit,
                  quantity: item.quantity,
                  unitCost: part.unitCost,
                  sortOrder,
                }
              }),
            },
          },
          select: { id: true, poNumber: true },
        })
      })

      revalidatePurchaseOrders()
      return order
    },
    {
      requiredPermissions: [
        { action: PermissionAction.CREATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'purchase_order_create',
        entity: 'PurchaseOrder',
        entityId: result.id,
        details: { key: 'purchase_order_create', params: { ref: result.poNumber ?? result.id } },
        metadata: { purchaseOrderId: result.id },
      }),
    }
  )
}

export async function updatePurchaseOrder(input: unknown) {
  return withAuth(
    async ({ organizationId }) => {
      const data = updatePurchaseOrderSchema.parse(input)
      const existing = await db.purchaseOrder.findFirst({
        where: { id: data.id, organizationId },
        select: { id: true, poNumber: true, status: true },
      })
      if (!existing) throw new Error('Purchase order not found')
      if (existing.status === 'cancelled') throw new Error('This purchase order is cancelled')

      const vendorId = data.vendorId === undefined ? undefined : data.vendorId || null
      if (vendorId) {
        const vendor = await db.vendor.findFirst({
          where: { id: vendorId, organizationId },
          select: { id: true },
        })
        if (!vendor) throw new Error('Vendor not found')
      }

      await db.purchaseOrder.updateMany({
        where: { id: data.id, organizationId },
        data: {
          ...(vendorId !== undefined ? { vendorId } : {}),
          ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        },
      })
      revalidatePurchaseOrders()
      return { id: existing.id, poNumber: existing.poNumber }
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'purchase_order_update',
        entity: 'PurchaseOrder',
        entityId: result.id,
        details: { key: 'purchase_order_update', params: { ref: result.poNumber ?? result.id } },
        metadata: { purchaseOrderId: result.id },
      }),
    }
  )
}

export async function updatePurchaseOrderStatus(input: unknown) {
  return withAuth(
    async ({ organizationId }) => {
      const data = updatePurchaseOrderStatusSchema.parse(input)
      const result = await db.$transaction(async (tx) => {
        const order = await tx.purchaseOrder.findFirst({
          where: { id: data.id, organizationId },
          select: {
            id: true,
            poNumber: true,
            status: true,
            serviceRecordId: true,
          },
        })
        if (!order) throw new Error('Purchase order not found')
        if (order.status === 'cancelled') throw new Error('This purchase order is cancelled')

        await tx.purchaseOrder.update({
          where: { id: order.id },
          data: {
            status: data.status,
            ...(data.status === 'ready' && order.status !== 'ready'
              ? { receivedAt: new Date() }
              : {}),
          },
        })
        let jobReleased = false
        if (data.status === 'ready') {
          jobReleased = await maybeReleaseJobAfterReady(
            tx,
            organizationId,
            order.id,
            order.serviceRecordId
          )
        }
        return { id: order.id, poNumber: order.poNumber, status: data.status, jobReleased }
      })
      revalidatePurchaseOrders()
      return result
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'purchase_order_status',
        entity: 'PurchaseOrder',
        entityId: result.id,
        details: {
          key: 'purchase_order_status',
          params: { ref: result.poNumber ?? result.id, status: result.status },
        },
        metadata: { purchaseOrderId: result.id, status: result.status },
      }),
    }
  )
}

export async function cancelPurchaseOrder(id: string) {
  return withAuth(
    async ({ organizationId }) => {
      const order = await db.purchaseOrder.findFirst({
        where: { id, organizationId },
        select: { id: true, poNumber: true, status: true },
      })
      if (!order) throw new Error('Purchase order not found')
      if (order.status === 'cancelled') return { id: order.id, poNumber: order.poNumber }
      await db.purchaseOrder.updateMany({
        where: { id, organizationId },
        data: { status: 'cancelled' },
      })
      revalidatePurchaseOrders()
      return { id: order.id, poNumber: order.poNumber }
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'purchase_order_cancel',
        entity: 'PurchaseOrder',
        entityId: result.id,
        details: { key: 'purchase_order_cancel', params: { ref: result.poNumber ?? result.id } },
        metadata: { purchaseOrderId: result.id },
      }),
    }
  )
}

export async function receivePurchaseOrderItems(input: unknown) {
  return withAuth(
    async ({ userId, organizationId }) => {
      const data = receivePurchaseOrderItemsSchema.parse(input)
      const result = await db.$transaction(async (tx) => {
        const order = await tx.purchaseOrder.findFirst({
          where: { id: data.purchaseOrderId, organizationId },
          include: {
            items: {
              select: {
                id: true,
                name: true,
                quantity: true,
                receivedQuantity: true,
                inventoryPartId: true,
              },
            },
          },
        })
        if (!order) throw new Error('Purchase order not found')
        const received = await receiveItemsInTransaction(
          tx,
          { userId, organizationId },
          {
            id: order.id,
            status: order.status,
            poNumber: order.poNumber,
            serviceRecordId: order.serviceRecordId,
          },
          order.items,
          data.items
        )
        return { ...received, id: order.id, poNumber: order.poNumber }
      })
      await onInventoryChanged(organizationId)
      revalidatePurchaseOrders()
      return result
    },
    {
      requiredPermissions: [
        { action: PermissionAction.UPDATE, subject: PermissionSubject.INVENTORY },
      ],
      audit: ({ result }) => ({
        action: 'purchase_order_receive',
        entity: 'PurchaseOrder',
        entityId: result.id,
        details: { key: 'purchase_order_receive', params: { ref: result.poNumber ?? result.id } },
        metadata: {
          purchaseOrderId: result.id,
          status: result.status,
          jobReleased: result.jobReleased,
        },
      }),
    }
  )
}
