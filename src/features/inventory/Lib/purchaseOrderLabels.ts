/** The job label stored on a purchase order so history survives deleting the job. */
export function keepRecordLabel(record: {
  title: string | null
  invoiceNumber: string | null
  id?: string
}): string | null {
  return record.invoiceNumber || record.title || null
}
