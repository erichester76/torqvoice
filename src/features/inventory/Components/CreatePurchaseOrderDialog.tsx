'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { Label } from '@/components/ui/label'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Textarea } from '@/components/ui/textarea'
import { getInventoryPartsList } from '../Actions/inventoryActions'
import { createPurchaseOrder } from '../Actions/purchaseOrderActions'
import type { VendorOption } from './VendorCombobox'

interface PartOption {
  id: string
  name: string
  partNumber: string | null
  unit: string | null
  unitCost: number
  quantity: number
}

export function CreatePurchaseOrderDialog({
  open,
  onOpenChange,
  vendors,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  vendors: VendorOption[]
}) {
  const t = useTranslations('inventory')
  const router = useRouter()
  const [parts, setParts] = useState<PartOption[]>([])
  const [loadingParts, setLoadingParts] = useState(false)
  const [saving, setSaving] = useState(false)
  const [vendorId, setVendorId] = useState('')
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<{ inventoryPartId: string; quantity: string }[]>([
    { inventoryPartId: '', quantity: '1' },
  ])

  useEffect(() => {
    if (!open) return
    setVendorId('')
    setNotes('')
    setRows([{ inventoryPartId: '', quantity: '1' }])
    setLoadingParts(true)
    getInventoryPartsList()
      .then((result) => {
        setParts(result.success && result.data ? result.data : [])
      })
      .catch(() => setParts([]))
      .finally(() => setLoadingParts(false))
  }, [open])

  const updateRow = (
    index: number,
    patch: Partial<{ inventoryPartId: string; quantity: string }>
  ) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const items = rows
      .map((row) => ({
        inventoryPartId: row.inventoryPartId,
        quantity: Number(row.quantity),
      }))
      .filter((item) => item.inventoryPartId && Number.isFinite(item.quantity) && item.quantity > 0)
    if (items.length === 0) {
      toast.error(t('purchaseOrders.itemsRequired'))
      return
    }
    setSaving(true)
    const result = await createPurchaseOrder({
      vendorId: vendorId || null,
      notes: notes.trim() || undefined,
      items,
    }).catch(() => null)
    setSaving(false)
    if (!result?.success || !result.data) {
      toast.error(result?.error || t('purchaseOrders.createFailed'))
      return
    }
    toast.success(t('purchaseOrders.created', { ref: result.data.poNumber ?? result.data.id }))
    onOpenChange(false)
    router.push(`/inventory/purchase-orders/${result.data.id}`)
    router.refresh()
  }

  const partOptions = parts.map((part) => ({
    value: part.id,
    label: part.partNumber ? `${part.name} (${part.partNumber})` : part.name,
    hint: t('purchaseOrders.onHand', { quantity: part.quantity }),
  }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{t('purchaseOrders.newPurchaseOrder')}</DialogTitle>
            <DialogDescription className="sr-only">
              {t('purchaseOrders.newPurchaseOrder')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="po-vendor">{t('purchaseOrders.vendor')}</Label>
              <SearchableSelect
                id="po-vendor"
                value={vendorId || '__none__'}
                onValueChange={(value) => setVendorId(value === '__none__' ? '' : value)}
                options={[
                  { value: '__none__', label: t('form.noVendor') },
                  ...vendors.map((vendor) => ({ value: vendor.id, label: vendor.name })),
                ]}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('purchaseOrders.items')}</Label>
              <div className="space-y-2">
                {rows.map((row, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <SearchableSelect
                        value={row.inventoryPartId}
                        onValueChange={(value) => updateRow(index, { inventoryPartId: value })}
                        options={partOptions}
                        placeholder={
                          loadingParts
                            ? t('purchaseOrders.loadingParts')
                            : t('purchaseOrders.selectPart')
                        }
                        emptyText={t('purchaseOrders.noParts')}
                        aria-label={t('purchaseOrders.part')}
                      />
                    </div>
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      value={row.quantity}
                      onChange={(e) => updateRow(index, { quantity: e.target.value })}
                      aria-label={t('purchaseOrders.quantity')}
                      className="w-24"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                      disabled={rows.length === 1}
                      aria-label={t('purchaseOrders.removeItem')}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((prev) => [...prev, { inventoryPartId: '', quantity: '1' }])}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                {t('purchaseOrders.addItem')}
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="po-notes">{t('purchaseOrders.notes')}</Label>
              <Textarea
                id="po-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              {t('form.cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('purchaseOrders.createPurchaseOrder')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
