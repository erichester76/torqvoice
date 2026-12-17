import { getTranslations } from 'next-intl/server'
import { getVendors } from '@/features/inventory/Actions/vendorActions'
import { pageTitle } from '@/lib/page-title'
import { VendorsClient } from './vendors-client'

export function generateMetadata() {
  return pageTitle('inventory')
}

export default async function VendorsPage() {
  const result = await getVendors({ includeArchived: true })
  const t = await getTranslations('inventory')
  if (!result.success || !result.data) {
    return <p className="p-4 text-muted-foreground">{result.error || t('vendors.loadFailed')}</p>
  }
  return <VendorsClient vendors={result.data} />
}
