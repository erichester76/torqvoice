'use client'

import { useRef } from 'react'
import { insertTextAtCursor } from '../Lib/userSmsTemplates'

/**
 * Inserts a template where the caret was.
 *
 * Opening the menu moves focus off the box, and with it the caret. The
 * position is remembered on the way out, and the text lands there.
 */
export function useSmsTemplateInsert(value: string, setValue: (next: string) => void) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const caret = useRef({ start: value.length, end: value.length })

  const remember = () => {
    const el = ref.current
    if (!el) return
    caret.current = {
      start: el.selectionStart ?? value.length,
      end: el.selectionEnd ?? value.length,
    }
  }

  const onPick = (insertion: string) => {
    const current = ref.current?.value ?? value
    const next = insertTextAtCursor(current, insertion, caret.current.start, caret.current.end)
    caret.current = { start: next.cursor, end: next.cursor }
    setValue(next.value)
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.cursor, next.cursor)
    })
  }

  return { ref, remember, onPick }
}
