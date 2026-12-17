'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

/** Parts, vendors and purchase orders are three views of the inventory area. */
export function InventorySectionNav() {
  const pathname = usePathname()
  const t = useTranslations('inventory.sections')
  const sections = [
    { href: '/inventory', label: t('parts'), active: pathname === '/inventory' },
    {
      href: '/inventory/vendors',
      label: t('vendors'),
      active: pathname.startsWith('/inventory/vendors'),
    },
    {
      href: '/inventory/purchase-orders',
      label: t('purchaseOrders'),
      active: pathname.startsWith('/inventory/purchase-orders'),
    },
  ]
  return (
    <nav
      className="flex w-fit shrink-0 items-center gap-1 rounded-lg bg-muted p-1"
      aria-label={t('label')}
    >
      {sections.map((section) => (
        <Link
          key={section.href}
          href={section.href}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            section.active
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {section.label}
        </Link>
      ))}
    </nav>
  )
}
