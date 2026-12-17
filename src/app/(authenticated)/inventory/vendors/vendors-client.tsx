'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Archive, Building2, MoreVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { ListPage } from '@/components/list-page'
import { useConfirm } from '@/components/confirm-dialog'
import { useGlassModal } from '@/components/glass-modal'
import { Badge } from '@/components/ui/badge'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { InventorySectionNav } from '@/features/inventory/Components/InventorySectionNav'
import {
  createVendor,
  deleteVendor,
  updateVendor,
} from '@/features/inventory/Actions/vendorActions'
import { isSupplierUrl, normalizeSupplierUrl } from '@/features/inventory/Lib/supplierUrl'

export interface VendorRow {
  id: string
  name: string
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  website: string | null
  notes: string | null
  isArchived: boolean
  _count: { parts: number; purchaseOrders: number }
}

export function VendorsClient({ vendors }: { vendors: VendorRow[] }) {
  const t = useTranslations('inventory')
  const router = useRouter()
  const confirm = useConfirm()
  const modal = useGlassModal()
  const [search, setSearch] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<VendorRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [archived, setArchived] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return vendors
    return vendors.filter((vendor) =>
      [vendor.name, vendor.contactName, vendor.email, vendor.phone]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(q))
    )
  }, [vendors, search])

  const openCreate = () => {
    setEditing(null)
    setArchived(false)
    setFormOpen(true)
  }
  const openEdit = (vendor: VendorRow) => {
    setEditing(vendor)
    setArchived(vendor.isArchived)
    setFormOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const name = String(formData.get('name') ?? '').trim()
    if (!name) return
    const rawWebsite = String(formData.get('website') ?? '').trim()
    const website = rawWebsite ? normalizeSupplierUrl(rawWebsite) : ''
    if (website && !isSupplierUrl(website)) {
      modal.open('error', t('errors.error'), t('vendors.websiteInvalid'))
      return
    }
    const input = {
      name,
      contactName: String(formData.get('contactName') ?? '').trim(),
      phone: String(formData.get('phone') ?? '').trim(),
      email: String(formData.get('email') ?? '').trim(),
      address: String(formData.get('address') ?? '').trim(),
      website,
      notes: String(formData.get('notes') ?? '').trim(),
    }
    setSaving(true)
    const result = editing
      ? await updateVendor({ ...input, id: editing.id, isArchived: archived }).catch(() => null)
      : await createVendor(input).catch(() => null)
    setSaving(false)
    if (result?.success) {
      toast.success(editing ? t('vendors.updated') : t('vendors.created'))
      setFormOpen(false)
      setEditing(null)
      router.refresh()
    } else {
      const error = result?.error || t('vendors.saveFailed')
      modal.open(
        'error',
        t('errors.error'),
        error.toLowerCase().includes('in use') ? t('vendors.inUse') : error
      )
    }
  }

  const handleDelete = async (vendor: VendorRow) => {
    const ok = await confirm({
      title: t('vendors.deleteTitle'),
      description: t('vendors.deleteDescription', { name: vendor.name }),
      confirmLabel: t('vendors.deleteConfirm'),
      icon: Trash2,
      destructive: true,
    })
    if (!ok) return
    const result = await deleteVendor(vendor.id).catch(() => null)
    if (result?.success) {
      toast.success(t('vendors.deleted', { name: vendor.name }))
      router.refresh()
    } else {
      const error = result?.error || t('vendors.deleteFailed')
      modal.open(
        'error',
        t('errors.error'),
        error.toLowerCase().includes('in use') ? t('vendors.inUse') : error
      )
    }
  }

  return (
    <>
      <PageHeader />
      <ListPage>
        <InventorySectionNav />
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('vendors.searchPlaceholder')}
              aria-label={t('vendors.searchPlaceholder')}
              className="h-9 pl-9"
            />
          </div>
          <Button size="sm" onClick={openCreate} className="h-9">
            <Plus className="mr-1 h-3.5 w-3.5" />
            {t('vendors.addVendor')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
          <Table>
            <TableHeader sticky>
              <TableRow>
                <TableHead>{t('vendors.name')}</TableHead>
                <TableHead className="hidden sm:table-cell">{t('vendors.contact')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('vendors.phone')}</TableHead>
                <TableHead className="hidden lg:table-cell">{t('vendors.email')}</TableHead>
                <TableHead className="text-right">{t('vendors.parts')}</TableHead>
                <TableHead className="text-right">{t('vendors.purchaseOrders')}</TableHead>
                <TableHead className="w-[50px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <Building2 className="h-6 w-6 opacity-50" />
                      {vendors.length === 0 ? t('vendors.empty') : t('vendors.noMatch')}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((vendor) => (
                  <TableRow key={vendor.id}>
                    <TableCell className="font-medium">
                      <div className="flex flex-wrap items-center gap-2">
                        {vendor.name}
                        {vendor.isArchived && (
                          <Badge variant="outline" className="text-[10px]">
                            <Archive className="mr-1 h-3 w-3" />
                            {t('vendors.archived')}
                          </Badge>
                        )}
                      </div>
                      {vendor.website && (
                        <a
                          href={vendor.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate text-xs text-primary hover:underline"
                        >
                          {vendor.website}
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-muted-foreground">
                      {vendor.contactName || '-'}
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground">
                      {vendor.phone || '-'}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-muted-foreground">
                      {vendor.email || '-'}
                    </TableCell>
                    <TableCell className="text-right">{vendor._count.parts}</TableCell>
                    <TableCell className="text-right">{vendor._count.purchaseOrders}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={t('openMenu')}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEdit(vendor)}>
                            <Pencil className="mr-2 h-4 w-4" />
                            {t('actions.edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => void handleDelete(vendor)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {t('actions.delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </ListPage>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <DialogHeader>
              <DialogTitle>
                {editing ? t('vendors.editVendor') : t('vendors.addVendor')}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {editing ? t('vendors.editVendor') : t('vendors.addVendor')}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="vendor-name">{t('vendors.name')} *</Label>
                <Input id="vendor-name" name="name" defaultValue={editing?.name ?? ''} required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="vendor-contact">{t('vendors.contact')}</Label>
                  <Input
                    id="vendor-contact"
                    name="contactName"
                    defaultValue={editing?.contactName ?? ''}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vendor-phone">{t('vendors.phone')}</Label>
                  <Input id="vendor-phone" name="phone" defaultValue={editing?.phone ?? ''} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vendor-email">{t('vendors.email')}</Label>
                  <Input
                    id="vendor-email"
                    name="email"
                    type="email"
                    defaultValue={editing?.email ?? ''}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vendor-website">{t('vendors.website')}</Label>
                  <Input
                    id="vendor-website"
                    name="website"
                    placeholder="https://"
                    defaultValue={editing?.website ?? ''}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-address">{t('vendors.address')}</Label>
                <Textarea
                  id="vendor-address"
                  name="address"
                  rows={2}
                  defaultValue={editing?.address ?? ''}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vendor-notes">{t('vendors.notes')}</Label>
                <Textarea
                  id="vendor-notes"
                  name="notes"
                  rows={2}
                  defaultValue={editing?.notes ?? ''}
                />
              </div>
              {editing && (
                <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                  <div>
                    <Label htmlFor="vendor-archived">{t('vendors.archived')}</Label>
                    <p className="text-xs text-muted-foreground">{t('vendors.archivedHint')}</p>
                  </div>
                  <Switch id="vendor-archived" checked={archived} onCheckedChange={setArchived} />
                </div>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                {t('form.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {editing ? t('form.saveChanges') : t('vendors.addVendor')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
