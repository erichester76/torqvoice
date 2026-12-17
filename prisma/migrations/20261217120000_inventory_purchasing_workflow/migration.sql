-- Vendors replace the free-text supplier columns on inventory parts, and
-- purchase orders / receiving are added for the purchasing workflow.

CREATE TABLE "vendors" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "website" TEXT,
    "notes" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendors_organizationId_idx" ON "vendors"("organizationId");

ALTER TABLE "vendors" ADD CONSTRAINT "vendors_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "purchase_orders" (
    "id" TEXT NOT NULL,
    "poNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ordered',
    "notes" TEXT,
    "orderedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "vendorId" TEXT,
    "serviceRecordId" TEXT,
    "serviceRecordLabel" TEXT,
    "quoteId" TEXT,
    "userId" TEXT,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "purchase_orders_organizationId_idx" ON "purchase_orders"("organizationId");
CREATE INDEX "purchase_orders_organizationId_status_idx" ON "purchase_orders"("organizationId", "status");
CREATE INDEX "purchase_orders_vendorId_idx" ON "purchase_orders"("vendorId");
CREATE INDEX "purchase_orders_serviceRecordId_idx" ON "purchase_orders"("serviceRecordId");

ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendorId_fkey"
    FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_serviceRecordId_fkey"
    FOREIGN KEY ("serviceRecordId") REFERENCES "service_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "purchase_order_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "partNumber" TEXT,
    "unit" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "receivedQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "purchaseOrderId" TEXT NOT NULL,
    "inventoryPartId" TEXT,

    CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "purchase_order_items_purchaseOrderId_idx" ON "purchase_order_items"("purchaseOrderId");
CREATE INDEX "purchase_order_items_inventoryPartId_idx" ON "purchase_order_items"("inventoryPartId");

ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchaseOrderId_fkey"
    FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_inventoryPartId_fkey"
    FOREIGN KEY ("inventoryPartId") REFERENCES "inventory_parts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill one vendor per workshop and supplier name (case-insensitive),
-- taking the contact details from the most recently updated part that names it.
INSERT INTO "vendors" (
    "id", "name", "phone", "email", "website", "isArchived", "createdAt", "updatedAt", "organizationId"
)
SELECT
    'vendor_' || md5(v."organizationId" || ':' || v."nameKey"),
    v."displayName",
    v."phone",
    v."email",
    v."website",
    false,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    v."organizationId"
FROM (
    SELECT
        ip."organizationId",
        lower(btrim(ip."supplier")) AS "nameKey",
        (array_agg(btrim(ip."supplier") ORDER BY ip."updatedAt" DESC))[1] AS "displayName",
        MAX(NULLIF(btrim(ip."supplierPhone"), '')) AS "phone",
        MAX(NULLIF(btrim(ip."supplierEmail"), '')) AS "email",
        MAX(NULLIF(btrim(ip."supplierUrl"), '')) AS "website"
    FROM "inventory_parts" ip
    WHERE ip."organizationId" IS NOT NULL
      AND btrim(COALESCE(ip."supplier", '')) <> ''
    GROUP BY ip."organizationId", lower(btrim(ip."supplier"))
) v;

ALTER TABLE "inventory_parts" ADD COLUMN "vendorId" TEXT;

UPDATE "inventory_parts" ip
SET "vendorId" = 'vendor_' || md5(ip."organizationId" || ':' || lower(btrim(ip."supplier")))
WHERE ip."organizationId" IS NOT NULL
  AND btrim(COALESCE(ip."supplier", '')) <> '';

CREATE INDEX "inventory_parts_vendorId_idx" ON "inventory_parts"("vendorId");

ALTER TABLE "inventory_parts" ADD CONSTRAINT "inventory_parts_vendorId_fkey"
    FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "inventory_parts" DROP COLUMN "supplier",
DROP COLUMN "supplierPhone",
DROP COLUMN "supplierEmail",
DROP COLUMN "supplierUrl";

ALTER TABLE "stock_movements" ADD COLUMN "purchaseOrderId" TEXT;
CREATE INDEX "stock_movements_purchaseOrderId_idx" ON "stock_movements"("purchaseOrderId");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_purchaseOrderId_fkey"
    FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
