import { useSyncExternalStore } from 'react'
import type { Kind } from './notifications'

export type BrowserNotificationEntry = {
  id: string
  workspaceId: string
  workspaceName: string
  projectId: string | null
  project: string | null
  issueId: string | null
  docId: string | null
  kind: Kind
  included: Kind[] | null
  count: number
  description: string | null
  actor: string | null
  clientName: string | null
  title: string
  key: string | null
  createdAt: string
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported'

export type BrowserNotificationState = {
  supported: boolean
  permission: BrowserNotificationPermission
  enabled: boolean
  active: boolean
}

export const browserNotificationIcon = '/icons/tsumiki-192.png'

const enabledKey = 'tsumiki-browser-notifications-enabled'
const shownKey = 'tsumiki-browser-notifications-shown'
const shownTtlMs = 24 * 60 * 60 * 1000
const maxShownEntries = 200

const stateListeners = new Set<() => void>()
const preferenceListeners = new Set<() => void>()
let fallbackEnabled: boolean | undefined
const fallbackShown = new Map<string, number>()

function emitState() {
  for (const listener of stateListeners) listener()
}

export function browserNotificationsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    typeof window.Notification === 'function'
  )
}

export function browserNotificationPermission(): BrowserNotificationPermission {
  if (!browserNotificationsSupported()) return 'unsupported'
  return window.Notification.permission
}

function readLocalEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const stored = window.localStorage.getItem(enabledKey)
    if (stored === 'false') return false
    if (stored === 'true') return true
  } catch {
    if (fallbackEnabled !== undefined) return fallbackEnabled
  }
  return fallbackEnabled ?? true
}

function writeLocalEnabled(value: boolean) {
  fallbackEnabled = value
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(enabledKey, value ? 'true' : 'false')
  } catch {}
}

export function isBrowserNotificationsEnabled(): boolean {
  return browserNotificationPermission() === 'granted' && readLocalEnabled()
}

export function setBrowserNotificationsEnabled(enabled: boolean) {
  writeLocalEnabled(enabled)
  emitState()
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!browserNotificationsSupported()) return 'unsupported'
  const result = await window.Notification.requestPermission()
  if (result === 'granted') writeLocalEnabled(true)
  emitState()
  return result
}

export function sendTestBrowserNotification(): Notification | null {
  if (!isBrowserNotificationsEnabled()) return null
  return new window.Notification('Tsumiki', {
    body: 'Browser notifications are working.',
    icon: browserNotificationIcon,
  })
}

function onStorage(event: StorageEvent) {
  if (event.key === null || event.key === enabledKey) emitState()
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') emitState()
}

function subscribeState(listener: () => void) {
  const first = stateListeners.size === 0
  stateListeners.add(listener)
  if (first && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  return () => {
    stateListeners.delete(listener)
    if (stateListeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}

function getStateSnapshot(): string {
  const permission = browserNotificationPermission()
  const enabled = permission === 'granted' && readLocalEnabled()
  return `${permission}:${enabled ? '1' : '0'}`
}

const serverSnapshot = () => 'unsupported:0'

export function useBrowserNotificationState(): BrowserNotificationState {
  const raw = useSyncExternalStore(subscribeState, getStateSnapshot, serverSnapshot)
  const [permission, flag] = raw.split(':') as [BrowserNotificationPermission, '0' | '1']
  const enabled = flag === '1'
  return {
    supported: permission !== 'unsupported',
    permission,
    enabled,
    active: permission === 'granted' && enabled,
  }
}

export function notifyBrowserNotificationPreferencesChanged() {
  for (const listener of preferenceListeners) listener()
}

export function onBrowserNotificationPreferencesChanged(listener: () => void) {
  preferenceListeners.add(listener)
  return () => {
    preferenceListeners.delete(listener)
  }
}

function loadShown(now: number): Map<string, number> {
  const entries = new Map<string, number>()
  const cutoff = now - shownTtlMs
  const add = (key: string, ts: number) => {
    if (typeof key === 'string' && typeof ts === 'number' && ts > cutoff) entries.set(key, ts)
  }
  for (const [k, ts] of fallbackShown) add(k, ts)
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(shownKey)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (Array.isArray(item) && item.length === 2) add(item[0], item[1])
          }
        }
      }
    } catch {}
  }
  return entries
}

function saveShown(entries: Map<string, number>) {
  const sorted = [...entries.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxShownEntries)
  fallbackShown.clear()
  for (const [k, ts] of sorted) fallbackShown.set(k, ts)
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(shownKey, JSON.stringify(sorted))
  } catch {}
}

// Records an entry as shown across tabs. Returns false if this version was already shown.
export function markNotificationShown(
  entry: Pick<BrowserNotificationEntry, 'id' | 'createdAt' | 'count'>,
  now = Date.now(),
): boolean {
  const key = `${entry.id}:${entry.createdAt}:${entry.count}`
  const entries = loadShown(now)
  if (entries.has(key)) return false
  entries.set(key, now)
  saveShown(entries)
  return true
}

export function resetShownNotifications() {
  fallbackShown.clear()
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(shownKey)
  } catch {}
}

function compact(text: string | null): string {
  return text ? text.replace(/\s+/g, ' ').trim() : ''
}

export function formatBrowserNotification(entry: BrowserNotificationEntry): {
  title: string
  body: string
} {
  const actor = (entry.actor ?? 'Someone') + (entry.clientName ? ' via ' + entry.clientName : '')
  const detail = compact(entry.description)
  if (entry.kind === 'invitation') {
    return {
      title: 'Workspace invitation',
      body: `${actor} invited you to ${detail || entry.title}`,
    }
  }
  const title = entry.key ? `${entry.key} · ${entry.title}` : entry.title
  let body: string
  switch (entry.kind) {
    case 'reminder':
      body = entry.project ? `Reminder · ${entry.project}` : 'Reminder'
      break
    case 'overdue':
      body = entry.project ? `Overdue · ${entry.project}` : 'Overdue'
      break
    case 'assigned':
      body = `${actor} assigned you`
      break
    case 'mention':
      body = detail ? `${actor} mentioned you: ${detail}` : `${actor} mentioned you`
      break
    case 'comment':
      body = detail ? `${actor} commented: ${detail}` : `${actor} commented`
      break
    case 'status':
      body = detail ? `${actor} changed the status to ${detail}` : `${actor} updated the status`
      break
    case 'agent':
      body = detail ? `${actor} ${detail}` : `${actor} updated this item`
      break
  }
  if (entry.count > 1) {
    body += ` · ${entry.count} updates`
    if (entry.kind !== 'mention' && entry.included?.includes('mention')) {
      body += ' · Mentioned you'
    }
  }
  return { title, body }
}

export type BrowserNotificationTarget =
  | { to: '/docs'; search: { project: string; doc: string } }
  | { to: '/issues'; search: { project: string; issue: string } }
  | { to: '/'; search: { todo: string } }
  | { to: '/inbox' }

export function browserNotificationPath(
  entry: Pick<BrowserNotificationEntry, 'projectId' | 'issueId' | 'docId' | 'kind'>,
): BrowserNotificationTarget {
  if (entry.kind === 'invitation') return { to: '/inbox' }
  if (entry.docId && entry.projectId)
    return { to: '/docs', search: { project: entry.projectId, doc: entry.docId } }
  if (entry.issueId && entry.projectId)
    return { to: '/issues', search: { project: entry.projectId, issue: entry.issueId } }
  if (entry.issueId) return { to: '/', search: { todo: entry.issueId } }
  return { to: '/inbox' }
}

export function browserNotificationHref(
  entry: Pick<BrowserNotificationEntry, 'projectId' | 'issueId' | 'docId' | 'kind'>,
): string {
  const target = browserNotificationPath(entry)
  if (target.to === '/inbox') return '/inbox'
  return target.to + '?' + new URLSearchParams(target.search)
}
