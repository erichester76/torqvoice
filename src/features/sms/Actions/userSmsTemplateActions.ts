'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { withAuth } from '@/lib/with-auth'
import { PermissionAction, PermissionSubject } from '@/lib/permissions'
import { parseUserSmsTemplate, sortUserSmsTemplates } from '../Lib/userSmsTemplates'

const READ = [{ action: PermissionAction.READ, subject: PermissionSubject.CUSTOMERS }]
const MANAGE = [{ action: PermissionAction.UPDATE, subject: PermissionSubject.SETTINGS }]

function fail(error: string, token?: string): never {
  throw new Error(token ? `${error}:${token}` : error)
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function revalidate() {
  revalidatePath('/settings/templates')
}

/**
 * The workshop's own texts, alphabetically, for the composer.
 *
 * Anyone who can read customers can insert one while typing. Writing them
 * is a settings change. The eight system texts are not in this list.
 */
export async function listUserSmsTemplates() {
  return withAuth(
    async ({ organizationId, userId }) => {
      const [rows, org, user] = await Promise.all([
        db.smsTemplate.findMany({
          where: { organizationId },
          select: { id: true, name: true, body: true },
        }),
        db.organization.findUnique({
          where: { id: organizationId },
          select: { name: true },
        }),
        db.user.findUnique({
          where: { id: userId },
          select: { name: true },
        }),
      ])
      return {
        templates: sortUserSmsTemplates(rows),
        companyName: org?.name ?? '',
        currentUser: user?.name ?? '',
      }
    },
    { requiredPermissions: READ }
  )
}

/** Saves a new text for this workshop. Not a send, so the demo may do it. */
export async function createUserSmsTemplate(input: { name: string; body: string }) {
  return withAuth(
    async ({ organizationId }) => {
      const parsed = parseUserSmsTemplate(input)
      if (!parsed.ok) fail(parsed.error, parsed.token)
      const { name, body } = parsed.value

      const clash = await db.smsTemplate.findFirst({
        where: { organizationId, name },
        select: { id: true },
      })
      if (clash) fail('duplicate_name')

      try {
        const created = await db.smsTemplate.create({
          data: { organizationId, name, body },
          select: { id: true },
        })
        revalidate()
        return { id: created.id, name, body }
      } catch (error) {
        if (isUniqueViolation(error)) fail('duplicate_name')
        throw error
      }
    },
    { requiredPermissions: MANAGE }
  )
}

export async function updateUserSmsTemplate(input: { id: string; name: string; body: string }) {
  return withAuth(
    async ({ organizationId }) => {
      const parsed = parseUserSmsTemplate(input)
      if (!parsed.ok) fail(parsed.error, parsed.token)
      const { name, body } = parsed.value

      const existing = await db.smsTemplate.findFirst({
        where: { id: input.id, organizationId },
        select: { id: true },
      })
      if (!existing) fail('not_found')

      const clash = await db.smsTemplate.findFirst({
        where: { organizationId, name, NOT: { id: input.id } },
        select: { id: true },
      })
      if (clash) fail('duplicate_name')

      await db.smsTemplate.updateMany({
        where: { id: input.id, organizationId },
        data: { name, body },
      })
      revalidate()
      return { id: input.id, name, body }
    },
    { requiredPermissions: MANAGE }
  )
}

export async function deleteUserSmsTemplate(input: { id: string }) {
  return withAuth(
    async ({ organizationId }) => {
      const { count } = await db.smsTemplate.deleteMany({
        where: { id: input.id, organizationId },
      })
      if (count === 0) fail('not_found')
      revalidate()
      return { id: input.id }
    },
    { requiredPermissions: MANAGE }
  )
}
