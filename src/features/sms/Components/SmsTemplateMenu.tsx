'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getSmsTemplates } from '../Actions/smsActions'
import { listUserSmsTemplates } from '../Actions/userSmsTemplateActions'
import { smsMenuEntries, type SmsMenuEntry } from '../Lib/userSmsTemplates'

interface SmsTemplateMenuProps {
  /** Receives the filled text, to drop in where the caret was. */
  onPick: (body: string) => void
  className?: string
  /**
   * Tokens this screen can fill, besides the workshop's name and the person
   * typing, which the list already knows. A template that still has a token
   * after that is left out.
   */
  variables?: Partial<Record<string, string | null | undefined>>
  /** Called before the menu takes focus, so the caret can be remembered. */
  onBeforeOpen?: () => void
}

/**
 * The workshop's saved texts, offered while typing, plus any system text
 * this screen can fill completely.
 *
 * A share link, a vehicle or an amount is only offered where the screen
 * knows it. Pasting a raw `{placeholder}` into a free-typed text is how a
 * customer would receive the braces.
 */
export function SmsTemplateMenu({
  onPick,
  className,
  variables,
  onBeforeOpen,
}: SmsTemplateMenuProps) {
  const t = useTranslations('messages.compose')
  const [entries, setEntries] = useState<SmsMenuEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const variableKey = JSON.stringify(variables ?? {})
  const variablesRef = useRef(variables)
  variablesRef.current = variables

  useEffect(() => {
    let cancelled = false
    const settle = async <T,>(run: () => Promise<T> | T): Promise<T | null> => {
      try {
        return (await run()) ?? null
      } catch {
        return null
      }
    }
    ;(async () => {
      const [user, system] = await Promise.all([
        settle(() => listUserSmsTemplates()),
        settle(() => getSmsTemplates()),
      ])
      if (cancelled) return
      const listed = user?.success && user.data ? user.data : null
      const systemData = system?.success && system.data ? system.data : null
      const known: Record<string, string> = {}
      if (listed?.companyName?.trim()) known.company_name = listed.companyName
      else if (systemData?.companyName?.trim()) known.company_name = systemData.companyName
      if (listed?.currentUser?.trim()) known.current_user = listed.currentUser
      else if (systemData?.currentUser?.trim()) known.current_user = systemData.currentUser
      for (const [key, value] of Object.entries(variablesRef.current ?? {})) {
        if (typeof value === 'string') known[key] = value
      }
      setEntries(
        smsMenuEntries({
          userTemplates: listed?.templates ?? [],
          systemTemplates: systemData?.templates ?? {},
          variables: known,
        })
      )
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
  }, [variableKey])

  if (!loaded || entries.length === 0) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={className}
          aria-label={t('templates')}
          onPointerDown={onBeforeOpen}
        >
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          {t('templates')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {entries.map((entry) => (
          <DropdownMenuItem
            key={entry.id}
            aria-label={entry.label}
            onClick={() => onPick(entry.body)}
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-sm">{entry.label}</span>
              {entry.label !== entry.body && (
                <span className="line-clamp-2 text-xs text-muted-foreground">{entry.body}</span>
              )}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
