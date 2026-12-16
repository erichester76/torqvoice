'use client'

import { useState, useTransition, useRef, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useConfirm } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { handleGated } from '@/components/upgrade-gate'
import { SmsTemplateMenu } from './SmsTemplateMenu'
import { Clock, Loader2, Send, MessageSquare, ChevronUp, Trash2 } from 'lucide-react'
import { useSmsTemplateInsert } from './useSmsTemplateInsert'
import { cn } from '@/lib/utils'
import { messengerRemainingParts, messengerReplyWindow } from '@/lib/messenger-window'
import {
  sendSmsToCustomer,
  sendMessengerToCustomer,
  getConversation,
  getMessengerConversation,
  deleteSmsMessage,
} from '../Actions/smsActions'
import { useNotificationStore } from '@/features/notifications/store/notificationStore'
import { setActiveConversation } from '@/features/messaging/activeConversation'
import { toast } from 'sonner'
import { MessageText } from '@/features/messaging/Components/MessageText'

interface Message {
  id: string
  direction: string
  body: string
  status: string
  createdAt: string | Date
  fromNumber: string
  toNumber: string
}

interface SmsConversationProps {
  customerId: string
  customerName: string
  customerPhone: string | null
  initialMessages: Message[]
  initialNextCursor: string | null
  /**
   * Texts a day from the platform's shared number, when the workshop has no
   * provider of its own. Replies to that number do not arrive.
   */
  platformSmsPerDay?: number | null
  /** Messenger replies go to the page-scoped id, not the phone number. */
  transport?: 'sms' | 'messenger'
  /** When the customer last wrote on Messenger; starts Meta's 24-hour reply window. */
  initialLastInboundAt?: string | Date | null
  className?: string
}

export function SmsConversation({
  customerId,
  customerName,
  customerPhone,
  initialMessages,
  initialNextCursor,
  platformSmsPerDay = null,
  transport = 'sms',
  initialLastInboundAt = null,
  className,
}: SmsConversationProps) {
  const messenger = transport === 'messenger'
  const t = useTranslations('messages.conversation')
  const tc = useTranslations('common.buttons')
  const [messages, setMessages] = useState<Message[]>(initialMessages)
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor)
  const [newMessage, setNewMessage] = useState('')
  const insert = useSmsTemplateInsert(newMessage, setNewMessage)
  const [mounted, setMounted] = useState(false)
  const [lastInboundAt, setLastInboundAt] = useState<string | Date | null>(initialLastInboundAt)
  const [now, setNow] = useState<Date>(() => new Date())
  const confirm = useConfirm()

  useEffect(() => {
    setMounted(true)
  }, [])

  // Keep the countdown moving while the thread is open, so the composer
  // locks the moment the customer's 24 hours run out.
  useEffect(() => {
    if (!messenger) return
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [messenger])

  const replyWindow = messenger ? messengerReplyWindow(lastInboundAt, now) : null
  const blocked = messenger && replyWindow?.open !== true
  const remainingParts =
    replyWindow?.open === true ? messengerRemainingParts(replyWindow.remainingMs) : null
  const remainingLabel = remainingParts
    ? remainingParts.hours > 0
      ? `${remainingParts.hours}h ${remainingParts.minutes}m`
      : `${remainingParts.minutes}m`
    : ''
  const [isSending, startSend] = useTransition()
  const [isLoadingMore, startLoadMore] = useTransition()
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setActiveConversation([
      messenger
        ? `/messages?channel=messenger&customerId=${customerId}`
        : `/messages?customerId=${customerId}`,
    ])
    return () => setActiveConversation(null)
  }, [customerId, messenger])

  const initialScrollDone = useRef(false)
  useEffect(() => {
    const el = scrollAreaRef.current
    if (!el) return

    if (!initialScrollDone.current) {
      initialScrollDone.current = true
      // Wait for layout to settle before scrolling to bottom
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight
        })
      })
    } else {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
  }, [messages.length])

  // Refetch conversation when a matching inbound SMS notification arrives via WS
  const loadConversation = useCallback(
    (cursor?: string) =>
      messenger
        ? getMessengerConversation(customerId, cursor)
        : getConversation(customerId, cursor),
    [customerId, messenger]
  )

  const refreshConversation = useCallback(async () => {
    const conv = await loadConversation()
    if (conv.success && conv.data) {
      setMessages(
        conv.data.messages.map((m) => ({
          ...m,
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : m.createdAt.toISOString(),
        }))
      )
      setNextCursor(conv.data.nextCursor)
      if (messenger && 'lastInboundAt' in conv.data) {
        setLastInboundAt(conv.data.lastInboundAt)
      }
    }
  }, [loadConversation, messenger])

  useEffect(() => {
    // Track the last notification count so we only react to new ones
    let lastCount = useNotificationStore.getState().notifications.length

    const unsub = useNotificationStore.subscribe((state) => {
      const { notifications } = state
      if (notifications.length <= lastCount) {
        lastCount = notifications.length
        return
      }
      lastCount = notifications.length

      // Check if the newest notification is an inbound SMS for this customer
      const latest = notifications[0]
      if (
        latest?.type === 'sms_inbound' &&
        latest.entityUrl ===
          (messenger
            ? `/messages?channel=messenger&customerId=${customerId}`
            : `/messages?customerId=${customerId}`)
      ) {
        refreshConversation()
      }
    })

    return unsub
  }, [customerId, messenger, refreshConversation])

  const handleSend = () => {
    if (!newMessage.trim() || blocked || (!messenger && !customerPhone)) return
    const body = newMessage.trim()
    setNewMessage('')

    startSend(async () => {
      // An action that cannot reach the server throws instead of answering.
      // Thrown inside a transition it would take the page down, so it is
      // caught and treated as a send that failed: the text goes back in the
      // box to send again.
      const result = await (messenger
        ? sendMessengerToCustomer({ customerId, body })
        : sendSmsToCustomer({ customerId, body })
      ).catch(() => null)
      if (result?.success) {
        // Refresh conversation. The message went; a list that cannot be read
        // back now catches up on the next refresh.
        const conv = await loadConversation().catch(() => null)
        if (conv?.success && conv.data) {
          setMessages(
            conv.data.messages.map((m) => ({
              ...m,
              createdAt: typeof m.createdAt === 'string' ? m.createdAt : m.createdAt.toISOString(),
            }))
          )
          setNextCursor(conv.data.nextCursor)
          if (messenger && 'lastInboundAt' in conv.data) {
            setLastInboundAt(conv.data.lastInboundAt)
          }
        }
      } else {
        if (!handleGated(result)) toast.error(result?.error ?? t('sendError'))
        setNewMessage(body)
      }
    })
  }

  const handleLoadOlder = () => {
    if (!nextCursor) return
    startLoadMore(async () => {
      // Caught: thrown inside a transition it would take the page down. The
      // button is ready to try again.
      const result = await loadConversation(nextCursor).catch(() => null)
      if (result?.success && result.data) {
        const older = result.data.messages.map((m) => ({
          ...m,
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : m.createdAt.toISOString(),
        }))
        setMessages((prev) => [...older, ...prev])
        setNextCursor(result.data.nextCursor)
      }
    })
  }

  const handleDeleteMessage = async (deleteTarget: Message) => {
    const ok = await confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      icon: Trash2,
      destructive: true,
    })
    if (!ok) return
    // An action that cannot reach the server throws instead of answering, so
    // it is caught and reported the way a refusal is.
    const result = await deleteSmsMessage(deleteTarget.id).catch(() => null)
    if (result?.success) {
      setMessages((prev) => prev.filter((m) => m.id !== deleteTarget.id))
      toast.success(t('messageDeleted'))
    } else {
      toast.error(result?.error || t('deleteError'))
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  if (!messenger && !customerPhone) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <MessageSquare className="mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">{t('noPhone', { name: customerName })}</p>
      </div>
    )
  }

  return (
    <div className={cn('flex flex-col h-[500px]', className)}>
      {/* Messages area — scrollable, fills available space */}
      <div ref={scrollAreaRef} className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3">
        {nextCursor && (
          <div className="flex justify-center">
            <Button variant="ghost" size="sm" onClick={handleLoadOlder} disabled={isLoadingMore}>
              {isLoadingMore ? (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
              ) : (
                <ChevronUp className="mr-1 h-3 w-3" />
              )}
              {t('loadOlder')}
            </Button>
          </div>
        )}

        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12">
            <MessageSquare className="mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">{t('empty', { name: customerName })}</p>
          </div>
        )}

        {messages.map((msg) => {
          const isOutbound = msg.direction === 'outbound'
          const time = mounted
            ? new Date(msg.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : ''
          return (
            <div
              key={msg.id}
              className={cn('group flex', isOutbound ? 'justify-end' : 'justify-start')}
            >
              {/* Delete button — before bubble for outbound, after for inbound */}
              {isOutbound && (
                <button
                  type="button"
                  onClick={() => handleDeleteMessage(msg)}
                  className="mr-2 self-center opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                  title={t('deleteMessage')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <div
                className={cn(
                  'max-w-[75%] rounded-2xl px-4 py-2',
                  isOutbound ? 'bg-primary text-primary-foreground' : 'bg-muted'
                )}
              >
                <MessageText body={msg.body} />
                <div
                  className={cn(
                    'mt-1 flex items-center gap-1.5 text-[10px]',
                    isOutbound ? 'text-primary-foreground/70 justify-end' : 'text-muted-foreground'
                  )}
                >
                  <span>{time}</span>
                  {isOutbound && <span className="capitalize">{msg.status}</span>}
                </div>
              </div>
              {!isOutbound && (
                <button
                  type="button"
                  onClick={() => handleDeleteMessage(msg)}
                  className="ml-2 self-center opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                  title={t('deleteMessage')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {/* Input area — pinned to bottom */}
      <div className="shrink-0 border-t bg-background p-4">
        {messenger && replyWindow && (
          <div className="mb-3 flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="space-y-1">
              {replyWindow.open && remainingLabel && (
                <p>{t('messengerWindowOpen', { time: remainingLabel })}</p>
              )}
              {replyWindow.reason === 'expired' && <p>{t('messengerWindowClosed')}</p>}
              {replyWindow.reason === 'none' && <p>{t('messengerWindowNoInbound')}</p>}
              {blocked && customerPhone && <p>{t('messengerSendSmsInstead')}</p>}
            </div>
          </div>
        )}
        <div className="mb-1.5 flex items-center justify-between">
          {!blocked && (
            <SmsTemplateMenu
              className="h-7 px-2 text-xs text-muted-foreground"
              variables={{ customer_name: customerName }}
              onBeforeOpen={insert.remember}
              onPick={insert.onPick}
            />
          )}
          {newMessage.length > 0 && (
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {newMessage.length}
            </span>
          )}
        </div>
        <div className="flex items-end gap-2">
          <Textarea
            ref={insert.ref}
            placeholder={
              blocked ? t('messengerLockedPlaceholder') : t('placeholder', { name: customerName })
            }
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onSelect={insert.remember}
            onClick={insert.remember}
            onKeyDown={handleKeyDown}
            disabled={blocked}
            onKeyUp={insert.remember}
            rows={2}
            className="resize-none"
          />
          <Button
            onClick={handleSend}
            disabled={isSending || blocked || !newMessage.trim()}
            size="icon"
            aria-label={t('sendMessage')}
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </div>
        {platformSmsPerDay != null && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t('sharedNumber', { limit: platformSmsPerDay })}
          </p>
        )}
      </div>
    </div>
  )
}
