import { getTranslations } from 'next-intl/server'
import { getPurchaseOrders } from '@/features/inventory/Actions/purchaseOrderActions'
import { getVendors } from '@/features/inventory/Actions/vendorActions'
import { pageTitle } from '@/lib/page-title'
import { PurchaseOrdersClient } from './purchase-orders-client'

export function generateMetadata() {
  return pageTitle('inventory')
}

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; vendorId?: string }>
}) {
  const params = await searchParams
  const [ordersResult, vendorsResult, t] = await Promise.all([
    getPurchaseOrders({ status: params.status, vendorId: params.vendorId }),
    getVendors(),
    getTranslations('inventory'),
  ])
  if (!ordersResult.success || !ordersResult.data) {
    return (
      <p className="p-4 text-muted-foreground">
        {ordersResult.error || t('purchaseOrders.loadFailed')}
      </p>
    )
  }
  const vendors = (vendorsResult.data ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    isArchived: v.isArchived,
  }))
  return (
    <PurchaseOrdersClient
      orders={ordersResult.data}
      vendors={vendors}
      status={params.status ?? ''}
      vendorId={params.vendorId ?? ''}
    />
  )
}
