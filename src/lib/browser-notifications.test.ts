import { beforeEach, describe, expect, test } from 'vitest'
import {
  arrayBufferToBase64Url,
  browserNotificationHref,
  browserNotificationPath,
  formatBrowserNotification,
  isNotificationShown,
  keysMatch,
  markNotificationShown,
  resetShownNotifications,
  serializePushSubscription,
  urlBase64ToUint8Array,
  type BrowserNotificationEntry,
} from './browser-notifications'

function entry(overrides: Partial<BrowserNotificationEntry> = {}): BrowserNotificationEntry {
  return {
    id: 'n-1',
    workspaceId: 'ws-1',
    workspaceName: 'Open Source',
    projectId: 'proj-1',
    project: 'Website',
    issueId: 'issue-1',
    docId: null,
    kind: 'assigned',
    included: ['assigned'],
    count: 1,
    description: null,
    actor: 'Alex',
    clientName: null,
    title: 'Fix login',
    key: 'WEB-12',
    createdAt: '2026-01-01T10:00:00.000Z',
    ...overrides,
  }
}

describe('formatBrowserNotification', () => {
  test('formats all notification kinds cleanly', () => {
    expect(
      formatBrowserNotification(
        entry({ kind: 'reminder', key: null, project: null, title: 'Pay rent' }),
      ),
    ).toEqual({
      title: 'Pay rent',
      body: 'Reminder',
    })

    expect(formatBrowserNotification(entry({ kind: 'overdue' }))).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Overdue · Website',
    })

    expect(formatBrowserNotification(entry({ kind: 'assigned' }))).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Alex assigned you',
    })

    expect(
      formatBrowserNotification(
        entry({
          kind: 'mention',
          key: null,
          issueId: null,
          docId: 'doc-1',
          title: 'API Spec',
          description: 'Please check\n  @sam today',
        }),
      ),
    ).toEqual({
      title: 'API Spec',
      body: 'Alex mentioned you: Please check @sam today',
    })

    expect(
      formatBrowserNotification(entry({ kind: 'comment', description: 'Looks good to me' })),
    ).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Alex commented: Looks good to me',
    })

    expect(
      formatBrowserNotification(entry({ kind: 'status', description: 'In Progress' })),
    ).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Alex changed the status to In Progress',
    })

    expect(
      formatBrowserNotification(
        entry({
          kind: 'agent',
          clientName: 'Claude',
          description: 'moved from Todo to Done',
        }),
      ),
    ).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Alex via Claude moved from Todo to Done',
    })

    expect(
      formatBrowserNotification(
        entry({
          kind: 'invitation',
          projectId: null,
          project: null,
          issueId: null,
          key: null,
          title: 'Open Source',
          description: 'Open Source',
        }),
      ),
    ).toEqual({
      title: 'Workspace invitation',
      body: 'Alex invited you to Open Source',
    })
  })

  test('appends bundled update counts and mention flag', () => {
    expect(
      formatBrowserNotification(
        entry({
          kind: 'status',
          description: 'Done',
          count: 3,
          included: ['assigned', 'mention', 'status'],
        }),
      ),
    ).toEqual({
      title: 'WEB-12 · Fix login',
      body: 'Alex changed the status to Done · 3 updates · Mentioned you',
    })
  })
})

describe('browserNotificationPath and href', () => {
  test('routes docs, issues, todos and invitations to their targets', () => {
    const docEntry = entry({ docId: 'doc-1', issueId: null, projectId: 'proj-1', kind: 'mention' })
    expect(browserNotificationPath(docEntry)).toEqual({
      to: '/docs',
      search: { project: 'proj-1', doc: 'doc-1' },
    })
    expect(browserNotificationHref(docEntry)).toBe('/docs?project=proj-1&doc=doc-1')

    const issueEntry = entry({ docId: null, issueId: 'issue-1', projectId: 'proj-1' })
    expect(browserNotificationPath(issueEntry)).toEqual({
      to: '/issues',
      search: { project: 'proj-1', issue: 'issue-1' },
    })
    expect(browserNotificationHref(issueEntry)).toBe('/issues?project=proj-1&issue=issue-1')

    const todoEntry = entry({ docId: null, issueId: 'todo-1', projectId: null })
    expect(browserNotificationPath(todoEntry)).toEqual({
      to: '/',
      search: { todo: 'todo-1' },
    })
    expect(browserNotificationHref(todoEntry)).toBe('/?todo=todo-1')
    expect(browserNotificationHref(todoEntry, true)).toBe('/?todo=todo-1&workspace=ws-1')
    expect(browserNotificationHref(entry(), true)).toBe(
      '/issues?project=proj-1&issue=issue-1&workspace=ws-1',
    )

    const inviteEntry = entry({ docId: null, issueId: null, projectId: null, kind: 'invitation' })
    expect(browserNotificationPath(inviteEntry)).toEqual({ to: '/inbox' })
    expect(browserNotificationHref(inviteEntry)).toBe('/inbox')
    expect(browserNotificationHref(inviteEntry, true)).toBe('/inbox')
  })
})

describe('markNotificationShown', () => {
  beforeEach(() => {
    resetShownNotifications()
  })

  test('deduplicates identical versions and allows updated counts or expired records', () => {
    const t0 = 1_700_000_000_000
    const first = { id: 'n-1', createdAt: '2026-01-01T10:00:00.000Z', count: 1 }
    expect(isNotificationShown(first, t0)).toBe(false)
    expect(markNotificationShown(first, t0)).toBe(true)
    expect(isNotificationShown(first, t0 + 500)).toBe(true)
    expect(markNotificationShown(first, t0 + 1000)).toBe(false)

    // Bundled update increments count and updates createdAt.
    const updated = { id: 'n-1', createdAt: '2026-01-01T10:01:00.000Z', count: 2 }
    expect(markNotificationShown(updated, t0 + 60_000)).toBe(true)
    expect(markNotificationShown(updated, t0 + 61_000)).toBe(false)

    // Expired after 24 hours.
    expect(markNotificationShown(first, t0 + 25 * 60 * 60 * 1000)).toBe(true)
  })
})

describe('web push key encoding', () => {
  test('round-trips base64url VAPID and subscription keys', () => {
    const bytes = new Uint8Array(65)
    bytes[0] = 0x04
    for (let i = 1; i < bytes.length; i++) bytes[i] = (i * 13) & 0xff
    const encoded = arrayBufferToBase64Url(bytes.buffer)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect([...urlBase64ToUint8Array(encoded)]).toEqual([...bytes])

    const auth = new Uint8Array(16).fill(42)
    const sub = {
      endpoint: 'https://push.example.org/sub/1',
      getKey: (name: PushEncryptionKeyName) =>
        name === 'p256dh' ? bytes.buffer : name === 'auth' ? auth.buffer : null,
    } as unknown as PushSubscription
    expect(serializePushSubscription(sub)).toEqual({
      endpoint: 'https://push.example.org/sub/1',
      p256dh: encoded,
      auth: arrayBufferToBase64Url(auth.buffer),
    })

    expect(keysMatch(bytes.buffer, encoded)).toBe(true)
    expect(keysMatch(auth.buffer, encoded)).toBe(false)
    expect(keysMatch(null, encoded)).toBe(false)
  })
})
