/**
 * The parts offered under a part line's name and number fields.
 *
 * Two sources feed the same list: the workshop's current stock, and parts the
 * workshop has billed before. A previously used part that is no longer in
 * stock is still worth offering — the shop knows its name, number and price —
 * but it is not linked to stock and does not move quantity when picked.
 */

export interface PartSuggestion {
  id: string
  name: string
  partNumber: string | null
  barcode?: string | null
  category?: string | null
  description?: string | null
  unit?: string | null
  unitCost: number
  sellPrice: number
  quantity: number
  /** False for a fee or consumable that is charged but never counted. */
  trackStock?: boolean
  tags?: string[]
  /**
   * Where the suggestion came from. Left out by callers that only have stock
   * items; those are treated as coming from inventory.
   */
  source?: 'inventory' | 'history'
  /** The markup on the last line that used a historical part. */
  markupPercent?: number
  /** When a historical part was last used, ISO. */
  lastUsedAt?: string | null
}

/** One distinct part from past work orders and quotes, newest use wins. */
export interface PreviousPart {
  name: string
  partNumber: string | null
  category: string | null
  unit: string | null
  unitCost: number
  markupPercent: number
  unitPrice: number
  lastUsedAt: string | null
}

const NO_PREVIOUS_PARTS: PreviousPart[] = []
export { NO_PREVIOUS_PARTS }

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

/**
 * Stock items first (they link and move stock), then previously used parts
 * that current stock does not already answer for.
 */
export function mergePartSuggestions(
  inventoryParts: readonly PartSuggestion[],
  previousParts: readonly PreviousPart[] = NO_PREVIOUS_PARTS
): PartSuggestion[] {
  const out: PartSuggestion[] = []
  const inventoryNames = new Set<string>()
  const inventoryNumbers = new Set<string>()

  for (const part of inventoryParts) {
    out.push({ ...part, source: part.source ?? 'inventory' })
    const name = normalize(part.name)
    if (name) inventoryNames.add(name)
    const number = normalize(part.partNumber)
    if (number) inventoryNumbers.add(number)
  }

  const seen = new Set<string>()
  for (const part of previousParts) {
    const name = normalize(part.name)
    if (!name) continue
    const number = normalize(part.partNumber)

    // Current stock wins whether the name or the number answers for it:
    // picking stock links the line and counts the stock, and a history row
    // beside it would just be a duplicate. A history row with the same
    // number under a new name is the same part too.
    if (inventoryNames.has(name) || (number && inventoryNumbers.has(number))) continue

    const key = number ? `number:${number}` : `name:${name}`
    if (seen.has(key)) continue
    seen.add(key)

    out.push({
      id: `previous:${key}`,
      name: part.name,
      partNumber: part.partNumber,
      category: part.category,
      unit: part.unit,
      unitCost: part.unitCost,
      // A historical suggestion shows and applies the price last billed. It
      // is not stock, so the workshop's stock markup does not reprice it.
      sellPrice: part.unitPrice,
      markupPercent: part.markupPercent,
      quantity: 0,
      source: 'history',
      lastUsedAt: part.lastUsedAt,
    })
  }

  return out
}
