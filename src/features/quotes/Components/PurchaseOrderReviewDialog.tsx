'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'
import { useFormatCurrency } from '@/components/currency-settings-context'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import type { VendorOption } from '@/features/inventory/Components/VendorCombobox'
import type {
  ConversionPurchaseItem,
  QuotePurchaseSuggestion,
} from '@/features/inventory/Lib/purchaseOrderTypes'
import { formatQuantity } from '@/lib/format-quantity'

interface RowState {
  selected: boolean
  quantity: string
  vendorId: string
}

/**
 * Shown when converting a quote whose linked stock parts cannot be covered
 * from current inventory. The workshop confirms (and can trim or redirect to
 * another vendor) what gets ordered before the work order is created.
 */
export function PurchaseOrderReviewDialog({
  open,
  onOpenChange,
  suggestions,
  vendors,
  confirming = false,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  suggestions: QuotePurchaseSuggestion[]
  vendors: VendorOption[]
  confirming?: boolean
  onConfirm: (items: ConversionPurchaseItem[]) => void
}) {
  const t = useTranslations('quotes.convertReview')
  const formatCurrency = useFormatCurrency()
  const [rows, setRows] = useState<Record<string, RowState>>({})

  useEffect(() => {
    if (!open) return
    setRows(
      Object.fromEntries(
        suggestions.map((item) => [
          item.inventoryPartId,
          {
            selected: true,
            quantity: String(item.shortage),
            vendorId: item.vendorId ?? '',
          },
        ])
      )
    )
  }, [open, suggestions])

  const vendorOptions = useMemo(() => {
    const seen = new Map<string, VendorOption>()
    for (const vendor of vendors) seen.set(vendor.id, vendor)
    for (const item of suggestions) {
      if (item.vendorId && !seen.has(item.vendorId)) {
        seen.set(item.vendorId, { id: item.vendorId, name: item.vendorName ?? item.vendorId })
      }
    }
    return [
      { value: '__none__', label: t('noVendor') },
      ...[...seen.values()].map((vendor) => ({ value: vendor.id, label: vendor.name })),
    ]
  }, [vendors, suggestions, t])

  const selected = suggestions.filter((item) => rows[item.inventoryPartId]?.selected)
  const selectedWithQty = selected.filter(
    (item) => Number(rows[item.inventoryPartId]?.quantity) > 0
  )

  const confirm = () => {
    const items: ConversionPurchaseItem[] = selectedWithQty.map((item) => {
      const row = rows[item.inventoryPartId]
      return {
        inventoryPartId: item.inventoryPartId,
        vendorId: row.vendorId || null,
        quantity: Number(row.quantity),
        unitCost: item.unitCost,
      }
    })
    onConfirm(items)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>{t('part')}</TableHead>
                  <TableHead className="text-right">{t('inStock')}</TableHead>
                  <TableHead className="text-right">{t('needed')}</TableHead>
                  <TableHead className="text-right">{t('orderQuantity')}</TableHead>
                  <TableHead>{t('vendor')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {suggestions.map((item) => {
                  const row = rows[item.inventoryPartId] ?? {
                    selected: false,
                    quantity: String(item.shortage),
                    vendorId: item.vendorId ?? '',
                  }
                  return (
                    <TableRow key={item.inventoryPartId}>
                      <TableCell>
                        <Checkbox
                          checked={row.selected}
                          onCheckedChange={(checked) =>
                            setRows((prev) => ({
                              ...prev,
                              [item.inventoryPartId]: { ...row, selected: checked === true },
                            }))
                          }
                          aria-label={t('selectPart', { name: item.name })}
                        />
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{item.name}</span>
                        {item.partNumber && (
                          <span className="block font-mono text-xs text-muted-foreground">
                            {item.partNumber}
                          </span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {formatCurrency(item.unitCost)} / {item.unit ?? t('unit')}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        {formatQuantity(item.availableQuantity, item.unit)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatQuantity(item.requestedQuantity, item.unit)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min="0"
                          step="any"
                          value={row.quantity}
                          onChange={(e) =>
                            setRows((prev) => ({
                              ...prev,
                              [item.inventoryPartId]: { ...row, quantity: e.target.value },
                            }))
                          }
                          aria-label={t('orderQuantityFor', { name: item.name })}
                          className="ml-auto h-8 w-24 text-right"
                          disabled={!row.selected}
                        />
                      </TableCell>
                      <TableCell className="min-w-[170px]">
                        <SearchableSelect
                          value={row.vendorId || '__none__'}
                          onValueChange={(value) =>
                            setRows((prev) => ({
                              ...prev,
                              [item.inventoryPartId]: {
                                ...row,
                                vendorId: value === '__none__' ? '' : value,
                              },
                            }))
                          }
                          options={vendorOptions}
                          disabled={!row.selected}
                          aria-label={t('vendorFor', { name: item.name })}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">{t('hint')}</p>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={confirming}
          >
            {t('cancel')}
          </Button>
          <Button type="button" onClick={confirm} disabled={confirming}>
            {confirming && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {selectedWithQty.length > 0 ? t('confirm') : t('convertWithout')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
