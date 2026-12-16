'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { AppCard } from '@/components/app-card'
import { useConfirm } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ReadOnlyWrapper } from '@/app/(authenticated)/settings/read-only-guard'
import {
  createUserSmsTemplate,
  deleteUserSmsTemplate,
  updateUserSmsTemplate,
} from '../Actions/userSmsTemplateActions'
import {
  SMS_TEMPLATE_BODY_MAX,
  SMS_TEMPLATE_NAME_MAX,
  SMS_TEMPLATE_TOKENS,
  parseUserSmsTemplate,
} from '../Lib/userSmsTemplates'

export interface UserSmsTemplateRow {
  id: string
  name: string
  body: string
}

interface Draft {
  id: string | null
  name: string
  body: string
}

/**
 * The workshop's own texts, under the eight system messages.
 *
 * Those stay where they are and still go out for an invoice, a quote, an
 * inspection, a status change and a payment. These are the ones a person
 * inserts by hand.
 */
export function UserSmsTemplates({ templates }: { templates: UserSmsTemplateRow[] }) {
  const t = useTranslations('settings.templates.userSms')
  const tc = useTranslations('common.buttons')
  const router = useRouter()
  const confirm = useConfirm()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const failureText = (error: string | undefined) => {
    if (!error) return t('failed')
    const [code, token] = error.split(':')
    switch (code) {
      case 'empty_name':
        return t('emptyName')
      case 'empty_body':
        return t('emptyBody')
      case 'name_too_long':
        return t('nameTooLong', { max: SMS_TEMPLATE_NAME_MAX })
      case 'body_too_long':
        return t('bodyTooLong', { max: SMS_TEMPLATE_BODY_MAX })
      case 'duplicate_name':
        return t('duplicateName')
      case 'unknown_placeholder':
        return t('unknownToken', { token: `{${token ?? ''}}` })
      case 'not_found':
        return t('notFound')
      default:
        return t('failed')
    }
  }

  const save = async () => {
    if (!draft) return
    const parsed = parseUserSmsTemplate(draft)
    if (!parsed.ok) {
      toast.error(failureText(parsed.token ? `${parsed.error}:${parsed.token}` : parsed.error))
      return
    }
    setSaving(true)
    const result = draft.id
      ? await updateUserSmsTemplate({ id: draft.id, ...parsed.value }).catch(() => null)
      : await createUserSmsTemplate(parsed.value).catch(() => null)
    setSaving(false)
    if (!result?.success) {
      toast.error(failureText(result?.error))
      return
    }
    toast.success(t('saved'))
    setDraft(null)
    router.refresh()
  }

  const remove = async (template: UserSmsTemplateRow) => {
    const ok = await confirm({
      title: t('removeTitle', { name: template.name }),
      description: t('removeBody'),
      confirmLabel: t('remove'),
      destructive: true,
    })
    if (!ok) return
    setBusyId(template.id)
    const result = await deleteUserSmsTemplate({ id: template.id }).catch(() => null)
    setBusyId(null)
    if (!result?.success) {
      toast.error(result?.error === 'not_found' ? t('notFound') : t('deleteFailed'))
      return
    }
    toast.success(t('deleted'))
    router.refresh()
  }

  const insertToken = (token: string) => {
    setDraft((current) => {
      if (!current) return current
      const piece = `{${token}}`
      return { ...current, body: current.body ? `${current.body} ${piece}` : piece }
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{t('title')}</h3>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        <ReadOnlyWrapper>
          <Button
            type="button"
            size="sm"
            onClick={() => setDraft({ id: null, name: '', body: '' })}
            className="gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('add')}
          </Button>
        </ReadOnlyWrapper>
      </div>

      <ReadOnlyWrapper>
        <AppCard title={t('title')} contentClassName="p-0">
          {templates.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('emptyHint')}</p>
            </div>
          ) : (
            <ul className="divide-y">
              {templates.map((template) => (
                <li key={template.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{template.name}</p>
                    <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-xs text-muted-foreground">
                      {template.body}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('editNamed', { name: template.name })}
                      onClick={() =>
                        setDraft({ id: template.id, name: template.name, body: template.body })
                      }
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('removeNamed', { name: template.name })}
                      disabled={busyId === template.id}
                      onClick={() => void remove(template)}
                    >
                      {busyId === template.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </AppCard>
      </ReadOnlyWrapper>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? t('editTitle') : t('addTitle')}</DialogTitle>
          </DialogHeader>
          {draft && (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
              className="contents"
            >
              <DialogBody className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="user-sms-template-name">{t('name')}</Label>
                  <Input
                    id="user-sms-template-name"
                    value={draft.name}
                    maxLength={SMS_TEMPLATE_NAME_MAX}
                    placeholder={t('namePlaceholder')}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="user-sms-template-body">{t('body')}</Label>
                  <Textarea
                    id="user-sms-template-body"
                    value={draft.body}
                    maxLength={SMS_TEMPLATE_BODY_MAX}
                    rows={4}
                    placeholder={t('bodyPlaceholder')}
                    onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">{t('tokensHint')}</p>
                  <div className="flex flex-wrap gap-1">
                    {SMS_TEMPLATE_TOKENS.map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => insertToken(token)}
                        className="cursor-pointer rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground"
                      >
                        {`{${token}}`}
                      </button>
                    ))}
                  </div>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                  {tc('cancel')}
                </Button>
                <Button type="button" disabled={saving} onClick={() => void save()}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {tc('save')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
