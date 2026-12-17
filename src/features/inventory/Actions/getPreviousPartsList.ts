'use server'

import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { PermissionAction, PermissionSubject } from '@/lib/permissions'
import { withAuth } from '@/lib/with-auth'
import type { PreviousPart } from '../Lib/partSuggestions'

interface PreviousPartRow {
  name: string
  partNumber: string | null
  category: string | null
  unit: string | null
  unitCost: number
  markupPercent: number
  unitPrice: number
  usedAt: Date | string | null
}

/**
 * Parts this workshop has already put on a work order or quote, once per
 * name/number pair, newest use winning. Rows whose latest use is linked to a
 * live inventory part are left out: the stock list already offers those, with
 * their current price and quantity.
 */
export async function getPreviousPartsList() {
  return withAuth(
    async ({ organizationId }) => {
      const rows = await db.$queryRaw<PreviousPartRow[]>(Prisma.sql`
        WITH used AS (
          SELECT
            sp."name",
            sp."partNumber",
            sp."category",
            sp."unit",
            sp."unitCost",
            sp."markupPercent",
            sp."unitPrice",
            sp."inventoryPartId",
            sr."serviceDate" AS "usedAt"
          FROM "public"."service_parts" sp
          JOIN "public"."service_records" sr ON sr."id" = sp."serviceRecordId"
          WHERE sr."organizationId" = ${organizationId}
            AND TRIM(sp."name") <> ''
          UNION ALL
          SELECT
            qp."name",
            qp."partNumber",
            qp."category",
            qp."unit",
            qp."unitCost",
            qp."markupPercent",
            qp."unitPrice",
            qp."inventoryPartId",
            q."createdAt" AS "usedAt"
          FROM "public"."quote_parts" qp
          JOIN "public"."quotes" q ON q."id" = qp."quoteId"
          WHERE q."organizationId" = ${organizationId}
            AND TRIM(qp."name") <> ''
        ),
        latest AS (
          SELECT
            u.*,
            ROW_NUMBER() OVER (
              PARTITION BY LOWER(TRIM(u."name")), LOWER(COALESCE(TRIM(u."partNumber"), ''))
              ORDER BY u."usedAt" DESC NULLS LAST
            ) AS rn
          FROM used u
        )
        SELECT
          l."name",
          l."partNumber",
          l."category",
          l."unit",
          l."unitCost",
          l."markupPercent",
          l."unitPrice",
          l."usedAt"
        FROM latest l
        LEFT JOIN "public"."inventory_parts" ip
          ON ip."id" = l."inventoryPartId"
         AND ip."organizationId" = ${organizationId}
         AND ip."isArchived" = false
        WHERE l.rn = 1
          AND ip."id" IS NULL
        ORDER BY LOWER(l."name") ASC
        LIMIT 500
      `)

      return rows.map(
        (row): PreviousPart => ({
          name: row.name,
          partNumber: row.partNumber,
          category: row.category,
          unit: row.unit,
          unitCost: Number(row.unitCost) || 0,
          markupPercent: Number(row.markupPercent) || 0,
          unitPrice: Number(row.unitPrice) || 0,
          lastUsedAt: row.usedAt
            ? row.usedAt instanceof Date
              ? row.usedAt.toISOString()
              : String(row.usedAt)
            : null,
        })
      )
    },
    {
      requiredPermissions: [
        { action: PermissionAction.READ, subject: PermissionSubject.INVENTORY },
      ],
    }
  )
}
