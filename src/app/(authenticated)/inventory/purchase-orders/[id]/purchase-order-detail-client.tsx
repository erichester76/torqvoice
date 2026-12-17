'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowUpRight, PackageCheck } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { useConfirm } from '@/components/confirm-dialog'
import { useDateSettings } from '@/components/date-settings-context'
import { useFormatCurrency } from '@/components/currency-settings-context'
import { formatQuantity } from '@/lib/format-quantity'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  cancelPurchaseOrder,
  receivePurchaseOrderItems,
  updatePurchaseOrderStatus,
} from '@/features/inventory/Actions/purchaseOrderActions'
import { formatDate, formatDateTime } from '@/lib/format'
import { remainingQuantity } from '@/features/inventory/Lib/purchaseOrderStatus'

interface DetailOrder {
  id: string
  poNumber: string | null
  status: string
  notes: string | null
  orderedAt: Date | string
  receivedAt: Date | string | null
  createdAt: Date | string
  vendor: { id: string; name: string; email?: string | null; phone?: string | null } | null
  serviceRecord: {
    id: string
    title: string
    invoiceNumber: string | null
    vehicleId: string | null
    status: string
    vehicle: { make: string; model: string; licensePlate: string | null } | null
  } | null
  items: {
    id: string
    name: string
    partNumber: string | null
    unit: string | null
    quantity: number
    receivedQuantity: number
    unitCost: number
    inventoryPart: {
      id: string
      name: string
      partNumber: string | null
      quantity: number
      unit: string | null
    } | null
  }[]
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

export function PurchaseOrderDetailClient({ order }: { order: DetailOrder }) {
  const t = useTranslations('inventory')
  const router = useRouter()
  const confirm = useConfirm()
  const formatCurrency = useFormatCurrency()
  const { dateFormat, timeFormat, timezone } = useDateSettings()
  const [busy, setBusy] = useState<string | null>(null)
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      order.items.map((item) => [
        item.id,
        String(remainingQuantity(item.quantity, item.receivedQuantity)),
      ])
    )
  )

  useEffect(() => {
    setQuantities(
      Object.fromEntries(
        order.items.map((item) => [
          item.id,
          String(remainingQuantity(item.quantity, item.receivedQuantity)),
        ])
      )
    )
  }, [order])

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

  const receive = async (items: { itemId: string; quantity: number }[]) => {
    if (items.length === 0) return
    setBusy('receive')
    const result = await receivePurchaseOrderItems({
      purchaseOrderId: order.id,
      items,
    }).catch(() => null)
    setBusy(null)
    if (!result?.success) {
      toast.error(result?.error || t('purchaseOrders.receiveFailed'))
      return
    }
    toast.success(t('purchaseOrders.receivedToast'))
    if (result.data?.jobReleased) {
      toast.info(t('purchaseOrders.jobReleased'))
    }
    router.refresh()
  }

  const receiveAll = () => {
    const items = order.items
      .map((item) => ({
        itemId: item.id,
        quantity: remainingQuantity(item.quantity, item.receivedQuantity),
      }))
      .filter((item) => item.quantity > 0)
    void receive(items)
  }

  const changeStatus = async (status: string) => {
    if (status === order.status) return
    setBusy('status')
    const result = await updatePurchaseOrderStatus({ id: order.id, status }).catch(() => null)
    setBusy(null)
    if (!result?.success) {
      toast.error(result?.error || t('purchaseOrders.statusFailed'))
      return
    }
    toast.success(t('purchaseOrders.statusUpdated'))
    if (result.data?.jobReleased) toast.info(t('purchaseOrders.jobReleased'))
    router.refresh()
  }

  const cancel = async () => {
    const ok = await confirm({
      title: t('purchaseOrders.cancelTitle'),
      description: t('purchaseOrders.cancelDescription', { ref: order.poNumber ?? order.id }),
      confirmLabel: t('purchaseOrders.cancelOrder'),
      destructive: true,
    })
    if (!ok) return
    setBusy('cancel')
    const result = await cancelPurchaseOrder(order.id).catch(() => null)
    setBusy(null)
    if (!result?.success) {
      toast.error(result?.error || t('purchaseOrders.cancelFailed'))
      return
    }
    toast.success(t('purchaseOrders.cancelledToast'))
    router.refresh()
  }

  const openItems = order.items.filter(
    (item) => remainingQuantity(item.quantity, item.receivedQuantity) > 0
  )
  const cancelled = order.status === 'cancelled'
  const total = order.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0)
  const allReceived =
    order.items.length > 0 &&
    order.items.every((item) => remainingQuantity(item.quantity, item.receivedQuantity) <= 0)

  return (
    <>
      <PageHeader />
      <div className="space-y-6 p-4 pt-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Button variant="ghost" size="sm" asChild className="-ml-2 h-7">
              <Link href="/inventory/purchase-orders">
                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                {t('purchaseOrders.backToList')}
              </Link>
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{order.poNumber ?? order.id}</h1>
              <Badge variant="outline" className={statusClass(order.status)}>
                {statusLabel(order.status)}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {order.vendor?.name ?? t('form.noVendor')} ·{' '}
              {formatDate(order.createdAt, dateFormat, timezone)}
            </p>
          </div>
          {!cancelled && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={order.status}
                onValueChange={(value) => void changeStatus(value)}
                disabled={busy !== null}
                className="w-[170px]"
                aria-label={t('purchaseOrders.status')}
                options={[
                  { value: 'ordered', label: statusLabel('ordered') },
                  { value: 'waiting_parts', label: statusLabel('waiting_parts') },
                  { value: 'ready', label: statusLabel('ready') },
                ]}
              />
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-destructive"
                onClick={() => void cancel()}
                disabled={busy !== null}
              >
                {t('purchaseOrders.cancelOrder')}
              </Button>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border bg-card px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{t('purchaseOrders.vendor')}</p>
            <p className="font-medium">{order.vendor?.name ?? t('form.noVendor')}</p>
            {order.vendor?.phone && (
              <p className="text-xs text-muted-foreground">{order.vendor.phone}</p>
            )}
            {order.vendor?.email && (
              <p className="text-xs text-muted-foreground">{order.vendor.email}</p>
            )}
          </div>
          <div className="rounded-lg border bg-card px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{t('purchaseOrders.workOrder')}</p>
            {order.serviceRecord ? (
              <Link
                href={
                  order.serviceRecord.vehicleId
                    ? `/vehicles/${order.serviceRecord.vehicleId}/service/${order.serviceRecord.id}`
                    : `/sales/${order.serviceRecord.id}`
                }
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                {order.serviceRecord.invoiceNumber || order.serviceRecord.title}
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            ) : (
              <p className="font-medium">-</p>
            )}
          </div>
          <div className="rounded-lg border bg-card px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{t('purchaseOrders.orderedAt')}</p>
            <p className="font-medium">
              {formatDateTime(order.orderedAt, dateFormat, timeFormat, timezone)}
            </p>
          </div>
          <div className="rounded-lg border bg-card px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{t('purchaseOrders.total')}</p>
            <p className="font-medium">{formatCurrency(total)}</p>
            {order.receivedAt && (
              <p className="text-xs text-muted-foreground">
                {t('purchaseOrders.receivedAtLabel', {
                  date: formatDate(order.receivedAt, dateFormat, timezone),
                })}
              </p>
            )}
          </div>
        </div>

        {order.notes && (
          <div className="rounded-lg border bg-card px-3 py-2 text-sm">
            <p className="text-[11px] text-muted-foreground">{t('purchaseOrders.notes')}</p>
            <p className="whitespace-pre-wrap">{order.notes}</p>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{t('purchaseOrders.items')}</h2>
            {!cancelled && openItems.length > 0 && (
              <Button size="sm" onClick={receiveAll} disabled={busy !== null}>
                <PackageCheck className="mr-1 h-3.5 w-3.5" />
                {t('purchaseOrders.receiveAll')}
              </Button>
            )}
            {!cancelled && openItems.length === 0 && allReceived && (
              <span className="text-sm text-muted-foreground">
                {t('purchaseOrders.allReceived')}
              </span>
            )}
          </div>

          <div className="overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('purchaseOrders.part')}</TableHead>
                  <TableHead className="text-right">{t('purchaseOrders.ordered')}</TableHead>
                  <TableHead className="text-right">{t('purchaseOrders.received')}</TableHead>
                  <TableHead className="hidden sm:table-cell text-right">
                    {t('purchaseOrders.remaining')}
                  </TableHead>
                  <TableHead className="text-right">{t('purchaseOrders.unitCost')}</TableHead>
                  <TableHead className="text-right">{t('purchaseOrders.total')}</TableHead>
                  {!cancelled && <TableHead className="w-[210px]" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.items.map((item) => {
                  const remaining = remainingQuantity(item.quantity, item.receivedQuantity)
                  const complete = remaining <= 0
                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        {item.inventoryPart ? (
                          <Link
                            href={`/inventory/${item.inventoryPart.id}`}
                            className="font-medium text-primary hover:underline"
                          >
                            {item.name}
                          </Link>
                        ) : (
                          <span className="font-medium">{item.name}</span>
                        )}
                        {item.partNumber && (
                          <span className="block font-mono text-xs text-muted-foreground">
                            {item.partNumber}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatQuantity(item.quantity, item.unit)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatQuantity(item.receivedQuantity, item.unit)}
                        {complete && (
                          <Badge
                            variant="outline"
                            className="ml-2 border-emerald-500/40 text-[10px] text-emerald-700 dark:text-emerald-300"
                          >
                            {t('purchaseOrders.receivedBadge')}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-right">
                        {formatQuantity(remaining, item.unit)}
                      </TableCell>
                      <TableCell className="text-right">{formatCurrency(item.unitCost)}</TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(item.unitCost * item.quantity)}
                      </TableCell>
                      {!cancelled && (
                        <TableCell>
                          {complete ? (
                            '-'
                          ) : (
                            <div className="flex items-center justify-end gap-2">
                              <Input
                                type="number"
                                min="0"
                                max={remaining}
                                step="any"
                                value={quantities[item.id] ?? ''}
                                onChange={(e) =>
                                  setQuantities((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                aria-label={t('purchaseOrders.receiveQuantityFor', {
                                  name: item.name,
                                })}
                                className="h-8 w-20 text-right"
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8"
                                disabled={busy !== null}
                                onClick={() => {
                                  const quantity = Number(quantities[item.id])
                                  if (!Number.isFinite(quantity) || quantity <= 0) return
                                  void receive([{ itemId: item.id, quantity }])
                                }}
                              >
                                {t('purchaseOrders.receive')}
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </>
  )
}
