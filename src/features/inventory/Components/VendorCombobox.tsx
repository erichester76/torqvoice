'use client'

import { Check, ChevronsUpDown, Loader2, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface VendorOption {
  id: string
  name: string
  isArchived?: boolean
  website?: string | null
}

/**
 * Searchable vendor picker for the inventory part form. Typing a name that
 * matches no active vendor offers to create it in one step, so adding a new
 * supplier does not mean leaving the part form first.
 */
export function VendorCombobox({
  id,
  value,
  vendors,
  onChange,
  onVendorCreated,
  placeholder,
  className,
}: {
  id?: string
  value: string
  vendors: VendorOption[]
  onChange: (value: string) => void
  onVendorCreated?: (vendor: VendorOption) => void
  placeholder?: string
  className?: string
}) {
  const t = useTranslations('inventory')
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const active = vendors.filter((vendor) => !vendor.isArchived)
  const selected = active.find((vendor) => vendor.id === value)
  const trimmed = search.trim()
  const exact = active.some((vendor) => vendor.name.toLowerCase() === trimmed.toLowerCase())

  const pick = (vendorId: string) => {
    onChange(vendorId === value ? '' : vendorId)
    setSearch('')
    setOpen(false)
  }

  const create = async () => {
    if (!trimmed || creating) return
    setCreating(true)
    try {
      const { createVendor } = await import('../Actions/vendorActions')
      const result = await createVendor({ name: trimmed })
      if (!result.success || !result.data) {
        toast.error(
          result.forbidden
            ? t('vendors.createForbidden')
            : result.error || t('vendors.createFailed')
        )
        return
      }
      const created = { id: result.data.id, name: result.data.name }
      onVendorCreated?.(created)
      onChange(created.id)
      setSearch('')
      setOpen(false)
    } catch {
      toast.error(t('vendors.createFailed'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn('h-9 w-full justify-between font-normal', className)}
        >
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>
            {selected?.name || placeholder || t('form.vendorPlaceholder')}
          </span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput
            placeholder={t('form.vendorSearch')}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty>
              {trimmed ? (
                <button
                  type="button"
                  disabled={creating}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
                  onClick={() => void create()}
                >
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {t('form.vendorCreate', { name: trimmed })}
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">{t('form.vendorNone')}</span>
              )}
            </CommandEmpty>
            <CommandGroup>
              <CommandItem value="__none__" onSelect={() => pick('')}>
                <Check className={cn('mr-2 h-3.5 w-3.5', !value ? 'opacity-100' : 'opacity-0')} />
                {t('form.noVendor')}
              </CommandItem>
              {active.map((vendor) => (
                <CommandItem key={vendor.id} value={vendor.name} onSelect={() => pick(vendor.id)}>
                  <Check
                    className={cn(
                      'mr-2 h-3.5 w-3.5',
                      value === vendor.id ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                  {vendor.name}
                </CommandItem>
              ))}
              {trimmed && !exact && (
                <CommandItem
                  value={`__create__${trimmed}`}
                  disabled={creating}
                  onSelect={() => void create()}
                >
                  {creating ? (
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="mr-2 h-3.5 w-3.5" />
                  )}
                  {t('form.vendorCreate', { name: trimmed })}
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
