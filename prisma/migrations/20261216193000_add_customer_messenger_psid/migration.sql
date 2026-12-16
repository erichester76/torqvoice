-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "messengerPsid" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "customers_organizationId_messengerPsid_key" ON "customers"("organizationId", "messengerPsid");
