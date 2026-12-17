'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { convertQuoteToServiceRecord } from '@/features/quotes/Actions/quoteActions'
import { PurchaseOrderReviewDialog } from './PurchaseOrderReviewDialog'
import { usePurchaseOrderReview } from './usePurchaseOrderReview'

/** Quick conversion of an accepted quote from the dashboard, with the stock review step. */
export function ConvertAcceptedQuoteButton({
  quoteId,
  vehicleId,
}: {
  quoteId: string
  vehicleId: string
}) {
  const t = useTranslations('dashboard')
  const router = useRouter()
  const [converting, setConverting] = useState(false)
  const review = usePurchaseOrderReview({ quoteId })

  const convert = async () => {
    await review.begin(async (purchaseOrders) => {
      setConverting(true)
      const result = await (purchaseOrders.length > 0
        ? convertQuoteToServiceRecord(quoteId, vehicleId, purchaseOrders)
        : convertQuoteToServiceRecord(quoteId, vehicleId)
      ).catch(() => null)
      setConverting(false)
      if (result?.success && result.data) {
        router.push(`/vehicles/${vehicleId}/service/${result.data.id}`)
        router.refresh()
      } else {
        toast.error(result?.error || t('quoteResponses.convertFailed'))
      }
    })
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-7 text-xs"
        onClick={() => void convert()}
        disabled={converting || review.checking}
      >
        {converting || review.checking ? (
          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
        ) : (
          <ArrowRight className="mr-1 h-3 w-3" />
        )}
        <span className="hidden sm:inline">{t('quoteResponses.convertToWorkOrder')}</span>
        <span className="sm:hidden">{t('quoteResponses.convert')}</span>
      </Button>
      <PurchaseOrderReviewDialog
        open={review.open}
        onOpenChange={(open) => {
          if (!open) review.cancel()
        }}
        suggestions={review.suggestions}
        vendors={review.vendors}
        confirming={review.confirming}
        onConfirm={(items) => void review.confirm(items)}
      />
    </>
  )
}
