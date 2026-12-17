/**
 * @vitest-environment node
 *
 * Vendor records are organisation-scoped: a workshop can list, create, edit,
 * archive and delete only its own suppliers, and a vendor still named by a
 * part or purchase order is refused as a delete (archive covers that case).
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
const db = vi.hoisted(() => ({
  vendor: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
}))
vi.mock('@/lib/db', () => ({ db }))

import {
  createVendor,
  deleteVendor,
  getVendors,
  updateVendor,
} from '@/features/inventory/Actions/vendorActions'

beforeEach(() => {
  vi.clearAllMocks()
  auth.organizationId = 'org-1'
})

describe('vendor actions', () => {
  it('lists only the workshop’s active vendors by default, and archived ones on request', async () => {
    db.vendor.findMany.mockResolvedValue([])
    await getVendors()
    expect(db.vendor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', isArchived: false },
      })
    )
    expect(auth.permissions).toEqual([{ action: 'read', subject: 'inventory' }])

    await getVendors({ includeArchived: true })
    expect(db.vendor.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' } })
    )
  })

  it('creates a vendor in the caller’s workshop, turning empty extras into null', async () => {
    db.vendor.create.mockResolvedValue({ id: 'v1', name: 'Mekonomen', organizationId: 'org-1' })
    const result = await createVendor({
      name: '  Mekonomen  ',
      contactName: '',
      phone: '555 0100',
      email: '',
      website: '',
      notes: '  ',
    })

    expect(result.success).toBe(true)
    expect(db.vendor.create).toHaveBeenCalledWith({
      data: {
        name: 'Mekonomen',
        contactName: null,
        phone: '555 0100',
        email: null,
        address: null,
        website: null,
        notes: null,
        organizationId: 'org-1',
      },
    })
    expect(auth.permissions).toEqual([{ action: 'create', subject: 'inventory' }])
  })

  it('updates only a vendor of the current workshop and can clear fields or archive it', async () => {
    db.vendor.updateMany.mockResolvedValue({ count: 1 })
    const result = await updateVendor({
      id: 'v1',
      phone: '',
      notes: '',
      isArchived: true,
    })
    expect(result.success).toBe(true)
    expect(db.vendor.updateMany).toHaveBeenCalledWith({
      where: { id: 'v1', organizationId: 'org-1' },
      data: { phone: null, notes: null, isArchived: true },
    })
  })

  it('refuses a vendor id belonging to another workshop', async () => {
    db.vendor.updateMany.mockResolvedValue({ count: 0 })
    const result = await updateVendor({ id: 'foreign', name: 'Other' })
    expect(result.success).toBe(false)
  })

  it('refuses to delete a vendor still used by parts or purchase orders', async () => {
    db.vendor.findFirst.mockResolvedValue({
      id: 'v1',
      name: 'Mekonomen',
      _count: { parts: 2, purchaseOrders: 0 },
    })
    const result = await deleteVendor('v1')
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/in use/i)
    expect(db.vendor.deleteMany).not.toHaveBeenCalled()
  })

  it('deletes an unused vendor scoped to the workshop', async () => {
    db.vendor.findFirst.mockResolvedValue({
      id: 'v1',
      name: 'Mekonomen',
      _count: { parts: 0, purchaseOrders: 0 },
    })
    db.vendor.deleteMany.mockResolvedValue({ count: 1 })
    const result = await deleteVendor('v1')
    expect(result.success).toBe(true)
    expect(db.vendor.deleteMany).toHaveBeenCalledWith({
      where: { id: 'v1', organizationId: 'org-1' },
    })
    expect(auth.permissions).toEqual([{ action: 'delete', subject: 'inventory' }])
  })
})
