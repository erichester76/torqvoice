/**
 * Saving, renaming and deleting a workshop's own SMS templates.
 *
 * A template belongs to one workshop. Another workshop's row is not listed
 * and cannot be edited or removed. The eight system texts stay in
 * AppSetting: nothing here writes one. Saving is not a send, so the public
 * demo may do it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const demoGuard = vi.hoisted(() => vi.fn())

vi.mock('@/lib/cached-session', () => ({
  getCachedSession: vi.fn(),
  getCachedMembership: vi.fn(),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/audit', () => ({
  logAudit: vi.fn(async () => undefined),
  auditDetails: (key: string) => ({ key }),
}))
vi.mock('@/lib/demo', () => ({
  isDemoMode: true,
  demoGuard: () => {
    demoGuard()
    throw new Error('This action is disabled on the demo.')
  },
}))
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: vi.fn() },
    organization: { findUnique: vi.fn() },
    smsTemplate: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

import { getCachedMembership, getCachedSession } from '@/lib/cached-session'
import { db } from '@/lib/db'
import {
  createUserSmsTemplate,
  deleteUserSmsTemplate,
  listUserSmsTemplates,
  updateUserSmsTemplate,
} from '@/features/sms/Actions/userSmsTemplateActions'

const ORG = 'org-a'

function asOwner() {
  vi.mocked(getCachedMembership).mockResolvedValue({
    organizationId: ORG,
    role: 'owner',
    roleId: null,
    customRole: null,
  } as never)
}

function asMember(permissions: { action: string; subject: string }[]) {
  vi.mocked(getCachedMembership).mockResolvedValue({
    organizationId: ORG,
    role: 'member',
    roleId: 'role-1',
    customRole: { isAdmin: false, permissions },
  } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getCachedSession).mockResolvedValue({
    user: { id: 'user-a', email: 'a@example.com', name: 'Ada Berg' },
  } as never)
  asOwner()
  vi.mocked(db.user.findUnique).mockResolvedValue({
    isSuperAdmin: false,
    name: 'Ada Berg',
  } as never)
  vi.mocked(db.organization.findUnique).mockResolvedValue({ name: 'Egeland Auto' } as never)
  vi.mocked(db.smsTemplate.findFirst).mockResolvedValue(null)
  vi.mocked(db.smsTemplate.findMany).mockResolvedValue([])
})

describe('creating a template', () => {
  it('stores the message as written, for this workshop only', async () => {
    vi.mocked(db.smsTemplate.create).mockResolvedValue({ id: 't1' } as never)

    const result = await createUserSmsTemplate({
      name: '  Closed Friday  ',
      body: 'Hello {customer_name}, we are closed Friday.',
    })

    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({ id: 't1', name: 'Closed Friday' })
    expect(vi.mocked(db.smsTemplate.create).mock.calls[0]?.[0]?.data).toEqual({
      organizationId: ORG,
      name: 'Closed Friday',
      body: 'Hello {customer_name}, we are closed Friday.',
    })
    expect(demoGuard).not.toHaveBeenCalled()
  })

  it('rejects an empty name, an empty message, a message that is too long, and an unknown token', async () => {
    for (const input of [
      { name: '  ', body: 'Hi' },
      { name: 'Hi', body: '  ' },
      { name: 'Hi', body: 'x'.repeat(1601) },
      { name: 'Hi', body: 'Now {status}.' },
    ]) {
      const result = await createUserSmsTemplate(input)
      expect(result.success).toBe(false)
    }
    expect(db.smsTemplate.create).not.toHaveBeenCalled()
  })

  it('rejects a name this workshop already uses', async () => {
    vi.mocked(db.smsTemplate.findFirst).mockResolvedValue({ id: 't1' } as never)

    const result = await createUserSmsTemplate({
      name: 'Closed Friday',
      body: 'We are closed Friday.',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('duplicate_name')
    expect(db.smsTemplate.create).not.toHaveBeenCalled()
    expect(vi.mocked(db.smsTemplate.findFirst).mock.calls[0]?.[0]?.where).toEqual({
      organizationId: ORG,
      name: 'Closed Friday',
    })
  })

  it('refuses a member who cannot edit settings', async () => {
    asMember([{ action: 'read', subject: 'customers' }])

    const result = await createUserSmsTemplate({
      name: 'Closed Friday',
      body: 'We are closed Friday.',
    })

    expect(result.success).toBe(false)
    expect(result.forbidden).toBe(true)
    expect(db.smsTemplate.create).not.toHaveBeenCalled()
  })
})

describe('changing and removing a template', () => {
  it('renames and rewrites this workshop’s template', async () => {
    vi.mocked(db.smsTemplate.findFirst)
      .mockResolvedValueOnce({ id: 't1' } as never)
      .mockResolvedValueOnce(null)
    vi.mocked(db.smsTemplate.updateMany).mockResolvedValue({ count: 1 } as never)

    const result = await updateUserSmsTemplate({
      id: 't1',
      name: 'Holiday hours',
      body: 'We are closed Friday.',
    })

    expect(result.success).toBe(true)
    const write = vi.mocked(db.smsTemplate.updateMany).mock.calls[0]?.[0]
    expect(write?.where).toEqual({ id: 't1', organizationId: ORG })
    expect(write?.data).toEqual({ name: 'Holiday hours', body: 'We are closed Friday.' })
  })

  it('does not change a template that belongs to another workshop', async () => {
    vi.mocked(db.smsTemplate.findFirst).mockResolvedValue(null)

    const result = await updateUserSmsTemplate({
      id: 'theirs',
      name: 'Holiday hours',
      body: 'We are closed Friday.',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('not_found')
    expect(db.smsTemplate.updateMany).not.toHaveBeenCalled()
    expect(vi.mocked(db.smsTemplate.findFirst).mock.calls[0]?.[0]?.where).toEqual({
      id: 'theirs',
      organizationId: ORG,
    })
  })

  it('removes this workshop’s template and leaves another workshop’s alone', async () => {
    vi.mocked(db.smsTemplate.deleteMany).mockResolvedValueOnce({ count: 1 } as never)

    const removed = await deleteUserSmsTemplate({ id: 't1' })
    expect(removed.success).toBe(true)
    expect(vi.mocked(db.smsTemplate.deleteMany).mock.calls[0]?.[0]?.where).toEqual({
      id: 't1',
      organizationId: ORG,
    })

    vi.mocked(db.smsTemplate.deleteMany).mockResolvedValueOnce({ count: 0 } as never)
    const missing = await deleteUserSmsTemplate({ id: 'theirs' })
    expect(missing.success).toBe(false)
    expect(missing.error).toBe('not_found')
  })
})

describe('listing templates', () => {
  it('returns this workshop’s templates, alphabetically, and no one else’s', async () => {
    vi.mocked(db.smsTemplate.findMany).mockResolvedValue([
      { id: '2', name: 'Reply YES', body: 'Reply YES to confirm.' },
      { id: '1', name: 'Closed Friday', body: 'We are closed Friday.' },
    ] as never)

    const result = await listUserSmsTemplates()

    expect(result.success).toBe(true)
    expect(result.data?.templates.map((template) => template.name)).toEqual([
      'Closed Friday',
      'Reply YES',
    ])
    expect(result.data?.companyName).toBe('Egeland Auto')
    expect(result.data?.currentUser).toBe('Ada Berg')
    expect(vi.mocked(db.smsTemplate.findMany).mock.calls[0]?.[0]).toMatchObject({
      where: { organizationId: ORG },
    })
  })

  it('lets someone who can text a customer read them', async () => {
    asMember([{ action: 'read', subject: 'customers' }])

    const result = await listUserSmsTemplates()

    expect(result.success).toBe(true)
    expect(db.smsTemplate.findMany).toHaveBeenCalled()
  })
})
