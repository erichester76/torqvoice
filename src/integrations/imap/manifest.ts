import type { ConnectorManifest } from '@/features/integrations/Lib/types'

/**
 * A mailbox watched over IMAP for customer replies.
 *
 * Works with any IMAP server, including Stalwart. Self-hosted only, for the
 * same reason as the other connectors that reach an address the workshop
 * types in: on the cloud instance such an address would let a workshop point
 * the server at whatever else runs next to it.
 */
export const manifest: ConnectorManifest = {
  id: 'imap',
  name: 'IMAP mailbox',
  category: 'messaging',
  countries: 'global',
  logo: '/images/integrations/imap.svg',
  docs: '/docs/integrations/imap',
  selfHostedOnly: true,
  auth: {
    type: 'api-key',
    fields: [
      {
        key: 'host',
        label: 'host',
        type: 'text',
        required: true,
        placeholder: 'mail.example.com',
      },
      {
        key: 'port',
        label: 'port',
        type: 'text',
        required: true,
        default: '993',
        placeholder: '993',
      },
      {
        key: 'user',
        label: 'user',
        type: 'text',
        required: true,
        placeholder: 'workshop@example.com',
      },
      { key: 'pass', label: 'pass', type: 'password', required: true },
    ],
  },
  capabilities: ['email.receive'],
  settings: [
    {
      key: 'mailbox',
      type: 'text',
      label: 'mailbox',
      help: 'mailboxHelp',
      required: true,
      default: 'INBOX',
    },
    { key: 'secure', type: 'boolean', label: 'secure', help: 'secureHelp', default: true },
    {
      key: 'rejectUnauthorized',
      type: 'boolean',
      label: 'rejectUnauthorized',
      help: 'rejectUnauthorizedHelp',
      default: true,
    },
    {
      key: 'markRead',
      type: 'boolean',
      label: 'markRead',
      help: 'markReadHelp',
      default: false,
    },
    {
      key: 'ignoreFrom',
      type: 'text',
      label: 'ignoreFrom',
      help: 'ignoreFromHelp',
    },
  ],
  schedules: [{ job: 'inbound.poll', everyMinutes: 2 }],
}
