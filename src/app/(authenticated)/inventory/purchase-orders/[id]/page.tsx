import { notFound } from 'next/navigation'
import { getPurchaseOrder } from '@/features/inventory/Actions/purchaseOrderActions'
import { pageTitle } from '@/lib/page-title'
import { PurchaseOrderDetailClient } from './purchase-order-detail-client'

export function generateMetadata() {
  return pageTitle('inventory')
}

export default async function PurchaseOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const result = await getPurchaseOrder(id)
  if (!result.success || !result.data) notFound()
  return <PurchaseOrderDetailClient order={result.data} />
}
