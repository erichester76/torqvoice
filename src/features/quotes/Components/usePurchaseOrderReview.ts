'use client'

import { useCallback, useRef, useState } from 'react'
import { getQuotePurchaseSuggestions } from '@/features/inventory/Actions/purchaseOrderActions'
import { getVendors } from '@/features/inventory/Actions/vendorActions'
import type { VendorOption } from '@/features/inventory/Components/VendorCombobox'
import type {
  ConversionPurchaseItem,
  QuotePurchaseSuggestion,
} from '@/features/inventory/Lib/purchaseOrderTypes'

/**
 * Runs the shortage check before a quote conversion and, when any part needs
 * ordering, holds the conversion until the review dialog is confirmed.
 * Without linked parts to check it goes straight on to the conversion.
 */
export function usePurchaseOrderReview({
  quoteId,
  enabled = true,
}: {
  quoteId: string
  /** False when the quote has no inventory-linked lines to check. */
  enabled?: boolean
}) {
  const [checking, setChecking] = useState(false)
  const [state, setState] = useState<{
    suggestions: QuotePurchaseSuggestion[]
    vendors: VendorOption[]
    confirming: boolean
  } | null>(null)
  const proceedRef = useRef<((items: ConversionPurchaseItem[]) => Promise<void>) | null>(null)

  const begin = useCallback(
    async (proceed: (items: ConversionPurchaseItem[]) => Promise<void>) => {
      if (!enabled) {
        await proceed([])
        return
      }
      setChecking(true)
      let suggestions: QuotePurchaseSuggestion[] = []
      let vendors: VendorOption[] = []
      try {
        const [suggestionResult, vendorResult] = await Promise.all([
          getQuotePurchaseSuggestions(quoteId),
          getVendors(),
        ])
        if (suggestionResult.success && suggestionResult.data) {
          suggestions = suggestionResult.data
        }
        if (vendorResult.success && vendorResult.data) {
          vendors = vendorResult.data.map((vendor) => ({
            id: vendor.id,
            name: vendor.name,
            isArchived: vendor.isArchived,
          }))
        }
      } catch {
        // A failed stock check must not stop the conversion itself.
      }
      setChecking(false)
      if (suggestions.length === 0) {
        await proceed([])
        return
      }
      proceedRef.current = proceed
      setState({ suggestions, vendors, confirming: false })
    },
    [enabled, quoteId]
  )

  const confirm = useCallback(async (items: ConversionPurchaseItem[]) => {
    const proceed = proceedRef.current
    setState((prev) => (prev ? { ...prev, confirming: true } : prev))
    proceedRef.current = null
    try {
      if (proceed) await proceed(items)
    } finally {
      setState(null)
    }
  }, [])

  const cancel = useCallback(() => {
    if (state?.confirming) return
    proceedRef.current = null
    setState(null)
  }, [state?.confirming])

  return {
    checking,
    open: !!state,
    suggestions: state?.suggestions ?? [],
    vendors: state?.vendors ?? [],
    confirming: state?.confirming ?? false,
    begin,
    confirm,
    cancel,
  }
}

export type PurchaseOrderReviewState = ReturnType<typeof usePurchaseOrderReview>
