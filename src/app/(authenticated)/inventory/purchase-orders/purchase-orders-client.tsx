'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useDateSettings } from '@/components/date-settings-context'
import { useFormatCurrency } from '@/components/currency-settings-context'
import { PageHeader } from '@/components/page-header'
import { ListPage } from '@/components/list-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { InventorySectionNav } from '@/features/inventory/Components/InventorySectionNav'
import { CreatePurchaseOrderDialog } from '@/features/inventory/Components/CreatePurchaseOrderDialog'
import type { VendorOption } from '@/features/inventory/Components/VendorCombobox'
import { formatDate } from '@/lib/format'
import { PackageCheck, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'

export interface PurchaseOrderListRow {
  id: string
  poNumber: string | null
  status: string
  orderedAt: string
  createdAt: string
  vendor: { id: string; name: string } | null
  serviceRecord: {
    id: string
    title: string
    invoiceNumber: string | null
    vehicleId: string | null
    vehicle: { make: string; model: string; licensePlate: string | null } | null
  } | null
  itemCount: number
  totalQuantity: number
  receivedQuantity: number
  totalCost: number
}

function statusClass(status: string) {
  switch (status) {
    case 'ready':
      return 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
    case 'waiting_parts':
      return 'border-orange-500/40 text-orange-700 dark:text-orange-300'
    case 'cancelled':
      return 'border-muted-foreground/30 text-muted-foreground'
    default:
      return 'border-blue-500/40 text-blue-700 dark:text-blue-300'
  }
}

export function PurchaseOrdersClient({
  orders,
  vendors,
  status,
  vendorId,
}: {
  orders: PurchaseOrderListRow[]
  vendors: VendorOption[]
  status: string
  vendorId: string
}) {
  const t = useTranslations('inventory')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { dateFormat, timezone } = useDateSettings()
  const formatCurrency = useFormatCurrency()
  const [createOpen, setCreateOpen] = useState(false)

  const navigate = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (!value || value === 'all') params.delete(key)
    else params.set(key, value)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  const statusLabel = (value: string) => {
    switch (value) {
      case 'ordered':
        return t('purchaseOrders.statuses.ordered')
      case 'waiting_parts':
        return t('purchaseOrders.statuses.waiting_parts')
      case 'ready':
        return t('purchaseOrders.statuses.ready')
      case 'cancelled':
        return t('purchaseOrders.statuses.cancelled')
      default:
        return value
    }
  }

  return (
    <>
      <PageHeader />
      <ListPage>
        <InventorySectionNav />
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SearchableSelect
            value={status || 'all'}
            onValueChange={(value) => navigate('status', value)}
            className="w-[170px]"
            options={[
              { value: 'all', label: t('purchaseOrders.allStatuses') },
              { value: 'open', label: t('purchaseOrders.openOrders') },
              { value: 'ordered', label: statusLabel('ordered') },
              { value: 'waiting_parts', label: statusLabel('waiting_parts') },
              { value: 'ready', label: statusLabel('ready') },
              { value: 'cancelled', label: statusLabel('cancelled') },
            ]}
          />
          <SearchableSelect
            value={vendorId || 'all'}
            onValueChange={(value) => navigate('vendorId', value)}
            className="w-[190px]"
            options={[
              { value: 'all', label: t('purchaseOrders.allVendors') },
              ...vendors.map((vendor) => ({ value: vendor.id, label: vendor.name })),
            ]}
          />
          <div className="ml-auto">
            <Button size="sm" className="h-9" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              {t('purchaseOrders.newPurchaseOrder')}
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
          <Table>
            <TableHeader sticky>
              <TableRow>
                <TableHead>{t('purchaseOrders.number')}</TableHead>
                <TableHead>{t('purchaseOrders.vendor')}</TableHead>
                <TableHead className="hidden md:table-cell">
                  {t('purchaseOrders.workOrder')}
                </TableHead>
                <TableHead>{t('purchaseOrders.status')}</TableHead>
                <TableHead className="hidden sm:table-cell">
                  {t('purchaseOrders.received')}
                </TableHead>
                <TableHead className="hidden lg:table-cell">
                  {t('purchaseOrders.orderedAt')}
                </TableHead>
                <TableHead className="text-right">{t('purchaseOrders.total')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <PackageCheck className="h-6 w-6 opacity-50" />
                      {t('purchaseOrders.empty')}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                orders.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell>
                      <Link
                        href={`/inventory/purchase-orders/${order.id}`}
                        className="font-mono font-medium text-primary hover:underline"
                      >
                        {order.poNumber ?? order.id}
                      </Link>
                    </TableCell>
                    <TableCell>{order.vendor?.name ?? t('form.noVendor')}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {order.serviceRecord ? (
                        <Link
                          href={
                            order.serviceRecord.vehicleId
                              ? `/vehicles/${order.serviceRecord.vehicleId}/service/${order.serviceRecord.id}`
                              : `/sales/${order.serviceRecord.id}`
                          }
                          className="text-primary hover:underline"
                        >
                          {order.serviceRecord.invoiceNumber || order.serviceRecord.title}
                        </Link>
                      ) : (
                        '-'
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={statusClass(order.status)}>
                        {statusLabel(order.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {order.receivedQuantity} / {order.totalQuantity}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-muted-foreground">
                      {formatDate(order.createdAt, dateFormat, timezone)}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(order.totalCost)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </ListPage>
      <CreatePurchaseOrderDialog open={createOpen} onOpenChange={setCreateOpen} vendors={vendors} />
    </>
  )
}
