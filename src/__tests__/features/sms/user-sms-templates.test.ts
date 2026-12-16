/**
 * A workshop's own SMS snippets: what may be saved, which tokens a screen
 * can fill, and where a picked snippet lands in the box being typed.
 *
 * The eight system texts stay in AppSetting. Opt-in and HELP wording stays
 * a translated string, not a token and not a row, so compliance copy cannot
 * be saved as an empty template.
 */

import { describe, expect, it } from 'vitest'
import {
  SMS_TEMPLATE_BODY_MAX,
  SMS_TEMPLATE_NAME_MAX,
  SMS_TEMPLATE_TOKENS,
  insertTextAtCursor,
  parseUserSmsTemplate,
  smsMenuEntries,
  smsTemplateReady,
  sortUserSmsTemplates,
} from '@/features/sms/Lib/userSmsTemplates'

describe('saving a template', () => {
  it('keeps the message the workshop wrote, placeholders and all', () => {
    const parsed = parseUserSmsTemplate({
      name: '  Hello  ',
      body: '  Hello {customer_name}, your {vehicle} is ready.  ',
    })

    expect(parsed).toEqual({
      ok: true,
      value: {
        name: 'Hello',
        body: 'Hello {customer_name}, your {vehicle} is ready.',
      },
    })
  })

  it('rejects an empty name or an empty message', () => {
    expect(parseUserSmsTemplate({ name: '   ', body: 'We are closed Friday.' })).toMatchObject({
      ok: false,
      error: 'empty_name',
    })
    expect(parseUserSmsTemplate({ name: 'Closed Friday', body: '   ' })).toMatchObject({
      ok: false,
      error: 'empty_body',
    })
  })

  it('rejects a name or a message longer than a text already accepts', () => {
    expect(
      parseUserSmsTemplate({ name: 'x'.repeat(SMS_TEMPLATE_NAME_MAX + 1), body: 'Hi' })
    ).toMatchObject({ ok: false, error: 'name_too_long' })
    expect(
      parseUserSmsTemplate({
        name: 'Closed Friday',
        body: 'x'.repeat(SMS_TEMPLATE_BODY_MAX + 1),
      })
    ).toMatchObject({ ok: false, error: 'body_too_long' })
    expect(
      parseUserSmsTemplate({
        name: 'x'.repeat(SMS_TEMPLATE_NAME_MAX),
        body: 'x'.repeat(SMS_TEMPLATE_BODY_MAX),
      }).ok
    ).toBe(true)
  })

  it('allows only the tokens a job already fills in', () => {
    expect(SMS_TEMPLATE_TOKENS).toEqual([
      'amount',
      'company_name',
      'current_user',
      'customer_name',
      'invoice_number',
      'share_link',
      'vehicle',
    ])

    const unknown = parseUserSmsTemplate({
      name: 'Status',
      body: 'Your {vehicle} is now {status}.',
    })
    expect(unknown).toMatchObject({ ok: false, error: 'unknown_placeholder', token: 'status' })

    expect(
      parseUserSmsTemplate({
        name: 'Invoice',
        body: 'View it here: {share_link}',
      }).ok
    ).toBe(true)
  })

  it('treats opt-in and HELP wording as ordinary text, not a template token', () => {
    expect(SMS_TEMPLATE_TOKENS).not.toEqual(expect.arrayContaining(['help', 'stop', 'opt_in']))
    const parsed = parseUserSmsTemplate({
      name: 'Keywords',
      body: 'Reply HELP for help. Reply STOP to opt out.',
    })
    expect(parsed).toMatchObject({
      ok: true,
      value: { body: 'Reply HELP for help. Reply STOP to opt out.' },
    })
  })
})

describe('which templates a screen may offer', () => {
  const templates = [
    { id: '2', name: 'Reply YES', body: 'Reply YES to confirm.' },
    { id: '1', name: 'Closed Friday', body: 'We are closed Friday.' },
    { id: '3', name: 'Invoice link', body: 'View it here: {share_link}' },
    { id: '4', name: 'Hello', body: 'Hello {customer_name}' },
    { id: '5', name: 'Sign-off', body: 'Regards {company_name}' },
  ]

  it('lists the workshop’s own templates by name, and skips one it cannot fill', () => {
    const entries = smsMenuEntries({
      userTemplates: templates,
      systemTemplates: {
        'sms.template.invoiceReady': 'Invoice ready: {share_link}',
        'sms.template.statusReady': 'Your vehicle is ready for pickup!',
      },
      variables: { customer_name: 'Ada Berg', company_name: 'Egeland Auto' },
    })

    expect(entries.map((entry) => entry.label)).toEqual([
      'Closed Friday',
      'Hello',
      'Reply YES',
      'Sign-off',
      'Your vehicle is ready for pickup!',
    ])
    expect(entries.find((entry) => entry.label === 'Hello')?.body).toBe('Hello Ada Berg')
    expect(entries.find((entry) => entry.label === 'Sign-off')?.body).toBe('Regards Egeland Auto')
    expect(entries.some((entry) => entry.body.includes('{'))).toBe(false)
  })

  it('offers a share-link template on the screen that knows the link', () => {
    const entries = smsMenuEntries({
      userTemplates: templates,
      systemTemplates: {},
      variables: {
        customer_name: 'Ada Berg',
        share_link: 'https://app.test/share/invoice/1',
      },
    })

    expect(entries.map((entry) => entry.label)).toContain('Invoice link')
    expect(entries.find((entry) => entry.id === '3')?.body).toBe(
      'View it here: https://app.test/share/invoice/1'
    )
  })

  it('leaves a template out when the value it needs is blank', () => {
    expect(smsTemplateReady('Regards {company_name}', { company_name: '   ' })).toBe(false)
    expect(smsTemplateReady('We are closed Friday.', {})).toBe(true)
  })

  it('sorts names alphabetically without caring about capitals', () => {
    expect(
      sortUserSmsTemplates([
        { name: 'Reply YES' },
        { name: "We're closed" },
        { name: 'alpha' },
        { name: 'Closed Friday' },
      ]).map((template) => template.name)
    ).toEqual(['alpha', 'Closed Friday', 'Reply YES', "We're closed"])
  })
})

describe('inserting into the message', () => {
  it('drops the text in at the cursor, replacing a selection', () => {
    expect(insertTextAtCursor('Hello world', 'there ', 6, 6)).toEqual({
      value: 'Hello there world',
      cursor: 12,
    })
    expect(insertTextAtCursor('Hello NAME', 'Ada', 6, 10)).toEqual({
      value: 'Hello Ada',
      cursor: 9,
    })
    expect(insertTextAtCursor('', 'We are closed Friday.', 0, 0)).toEqual({
      value: 'We are closed Friday.',
      cursor: 'We are closed Friday.'.length,
    })
  })
})
