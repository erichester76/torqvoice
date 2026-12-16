'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Search, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useDebouncedSearch } from '@/hooks/use-debounced-search'
import { searchCustomers } from '@/features/customers/Actions/customerActions'
import { isMessengerAddress } from '@/lib/messenger-address'
import { attachSenderToCustomer } from '../Actions/attachSenderToCustomer'

interface CustomerOption {
  id: string
  name: string
  company: string | null
}

/**
 * Picks an existing customer to attach an unknown SMS or Messenger thread to.
 *
 * The search goes through the workshop's own customers. Choosing one asks the
 * server to attach the sender; an SMS number that would replace the customer's
 * current phone comes back as a confirmation step before anything is saved.
 */
export function AttachSenderDialog({
  open,
  onOpenChange,
  contact,
  onAttached,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contact: string
  onAttached: (customer: { id: string; name: string }) => void
}) {
  const t = useTranslations('messaging.inbox.attach')
  const tc = useTranslations('common.buttons')
  const messenger = isMessengerAddress(contact)
  const [results, setResults] = useState<CustomerOption[]>([])
  const [searching, setSearching] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingPhone, setPendingPhone] = useState<{
    customer: { id: string; name: string }
    existingPhone: string
  } | null>(null)

  const runSearch = useCallback(async (term?: string) => {
    setSearching(true)
    try {
      const result = await searchCustomers(term)
      setResults(result.success && result.data ? result.data : [])
    } catch {
      setResults([])
    } finally {
      setSearching(false)
    }
  }, [])

  const { value: search, setValue: setSearch } = useDebouncedSearch('', runSearch)

  useEffect(() => {
    if (!open) return
    setSearch('')
    setError(null)
    setPendingPhone(null)
    setSubmitting(false)
    void runSearch(undefined)
  }, [open, runSearch, setSearch])

  const close = (next: boolean) => {
    if (!next) {
      setError(null)
      setPendingPhone(null)
    }
    onOpenChange(next)
  }

  const attach = async (customer: { id: string; name: string }, replacePhone = false) => {
    setSubmitting(true)
    setError(null)
    try {
      const result = await attachSenderToCustomer({
        contact,
        channel: messenger ? 'messenger' : 'sms',
        customerId: customer.id,
        replacePhone,
      })
      if (!result.success || !result.data) {
        setError(result.error ?? t('attachFailed'))
        return
      }
      if (result.data.status === 'phone-confirmation') {
        setPendingPhone({
          customer: result.data.customer,
          existingPhone: result.data.existingPhone,
        })
        return
      }
      close(false)
      onAttached(result.data.customer)
    } catch {
      setError(t('attachFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        {pendingPhone ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('phoneConfirmTitle')}</DialogTitle>
              <DialogDescription>
                {t('phoneConfirmDescription', {
                  name: pendingPhone.customer.name,
                  existingPhone: pendingPhone.existingPhone,
                  newPhone: contact,
                })}
              </DialogDescription>
            </DialogHeader>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => close(false)}
              >
                {tc('cancel')}
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void attach(pendingPhone.customer, true)}
              >
                {submitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {t('replacePhone')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>
                {messenger ? t('descriptionMessenger') : t('descriptionSms')}
              </DialogDescription>
            </DialogHeader>

            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('searchPlaceholder')}
                className="h-9 pl-8"
                autoFocus
              />
              {searching && (
                <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
              )}
            </div>

            <div className="max-h-72 min-h-24 overflow-y-auto rounded-lg border">
              {searching && results.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : results.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {search ? t('noMatches') : t('noCustomers')}
                </p>
              ) : (
                results.map((customer) => (
                  <button
                    key={customer.id}
                    type="button"
                    disabled={submitting}
                    className="flex w-full items-center gap-3 border-b px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-muted/50 disabled:opacity-60"
                    onClick={() => void attach(customer)}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
                      <User className="h-4 w-4 text-muted-foreground" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {customer.name}
                        {customer.company && (
                          <span className="text-muted-foreground"> · {customer.company}</span>
                        )}
                      </span>
                    </span>
                    {submitting && <Loader2 className="ml-auto h-4 w-4 animate-spin" />}
                  </button>
                ))
              )}
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
