'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'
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
import { createInventoryPart } from '../Actions/inventoryActions'

/** The new stock item a part line links to after the dialog saves. */
export interface LinkedInventoryPart {
  id: string
  name: string
  partNumber: string | null
  category: string | null
  unit: string | null
  unitCost: number
  sellPrice: number
  quantity: number
  trackStock?: boolean
}

/**
 * A small form for turning a typed part line into a stock item and linking
 * the line to it in one step. It carries the line's fields over as a starting
 * point so the shop only has to confirm the stock quantity (and anything else
 * it wants to add), rather than retype the part in the inventory screen.
 */
export function AddPartToInventoryDialog({
  open,
  onOpenChange,
  initial,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: {
    name: string
    partNumber?: string | null
    category?: string | null
    unit?: string | null
    unitCost?: number
    unitPrice?: number
    quantity?: number
  }
  onCreated: (part: LinkedInventoryPart) => void
}) {
  const t = useTranslations('inventory')
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const name = String(formData.get('name') ?? '').trim()
    if (!name) return

    setLoading(true)
    try {
      const result = await createInventoryPart({
        name,
        partNumber: String(formData.get('partNumber') ?? '').trim() || undefined,
        category: String(formData.get('category') ?? '').trim() || undefined,
        unit: String(formData.get('unit') ?? '').trim() || undefined,
        quantity: Number(formData.get('quantity')) || 0,
        unitCost: Number(formData.get('unitCost')) || 0,
        sellPrice: Number(formData.get('sellPrice')) || 0,
      })

      if (!result.success || !result.data) {
        toast.error(
          result.forbidden
            ? t('addToInventory.forbidden')
            : result.error || t('addToInventory.failed')
        )
        return
      }

      const created = result.data
      onCreated({
        id: created.id,
        name: created.name,
        partNumber: created.partNumber ?? null,
        category: created.category ?? null,
        unit: created.unit ?? null,
        unitCost: created.unitCost,
        sellPrice: created.sellPrice,
        quantity: created.quantity,
        trackStock: created.trackStock,
      })
      toast.success(t('addToInventory.added', { name: created.name }))
      onOpenChange(false)
      router.refresh()
    } catch {
      toast.error(t('addToInventory.failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{t('addToInventory.title')}</DialogTitle>
            <DialogDescription>
              {t('addToInventory.description', { name: initial.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="add-inventory-name">{t('form.nameLabel')}</Label>
                <Input id="add-inventory-name" name="name" defaultValue={initial.name} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-part-number">{t('form.partNumber')}</Label>
                <Input
                  id="add-inventory-part-number"
                  name="partNumber"
                  defaultValue={initial.partNumber ?? ''}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-category">{t('form.category')}</Label>
                <Input
                  id="add-inventory-category"
                  name="category"
                  defaultValue={initial.category ?? ''}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-unit">{t('form.unit')}</Label>
                <Input id="add-inventory-unit" name="unit" defaultValue={initial.unit ?? ''} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-quantity">{t('form.quantity')}</Label>
                <Input
                  id="add-inventory-quantity"
                  name="quantity"
                  type="number"
                  min="0"
                  step="any"
                  aria-describedby="add-inventory-quantity-hint"
                  defaultValue={initial.quantity ?? 0}
                />
                <p id="add-inventory-quantity-hint" className="text-xs text-muted-foreground">
                  {t('addToInventory.quantityHint')}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-unit-cost">{t('form.unitCost')}</Label>
                <Input
                  id="add-inventory-unit-cost"
                  name="unitCost"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={initial.unitCost ?? 0}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="add-inventory-sell-price">{t('form.sellPrice')}</Label>
                <Input
                  id="add-inventory-sell-price"
                  name="sellPrice"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={initial.unitPrice ?? 0}
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              {t('form.cancel')}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('form.addPart')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
