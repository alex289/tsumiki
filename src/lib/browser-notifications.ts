import { useSyncExternalStore } from 'react'
import type { Kind, PushSubscriptionInput } from './notifications'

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
  pushSupported: boolean
  iosNeedsInstall: boolean
  permission: BrowserNotificationPermission
  enabled: boolean
  pushSubscribed: boolean
  pushRevision: number
  active: boolean
}

export const browserNotificationIcon = '/icons/tsumiki-192.png'

const enabledKey = 'tsumiki-browser-notifications-enabled'
const optInUserKey = 'tsumiki-push-user-id'
const pendingSignOutCleanupKey = 'tsumiki-push-signout-cleanup'
const shownKey = 'tsumiki-browser-notifications-shown'
const channelName = 'tsumiki-browser-notifications'
const shownTtlMs = 24 * 60 * 60 * 1000
const maxShownEntries = 200

const stateListeners = new Set<() => void>()
const preferenceListeners = new Set<() => void>()
let fallbackEnabled: boolean | undefined
let fallbackOptInUser: string | null = null
let pushSubscribedState = false
let pushRevisionState = 0
let broadcastChannel: BroadcastChannel | null = null
const fallbackShown = new Map<string, number>()

function emitState() {
  for (const listener of stateListeners) listener()
}

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(channelName)
      broadcastChannel.onmessage = (event) => {
        const data = event.data as { type?: string; subscribed?: boolean } | null
        if (data?.type === 'push-state' && typeof data.subscribed === 'boolean') {
          pushSubscribedState = data.subscribed
          pushRevisionState++
          emitState()
        }
      }
    } catch {
      return null
    }
  }
  return broadcastChannel
}

export function browserNotificationsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    typeof window.Notification === 'function'
  )
}

export function pushNotificationsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    browserNotificationsSupported() &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  )
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  )
}

// iOS Safari only exposes Web Push and Notification APIs once installed to the Home Screen.
export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || isStandalonePwa()) return false
  const ua = window.navigator.userAgent
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  return ios && !pushNotificationsSupported()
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

export function readPushOptInUser(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(optInUserKey)
  } catch {
    return fallbackOptInUser
  }
}

export function setPushOptInUser(userId: string) {
  fallbackOptInUser = userId
  clearPendingPushSignOutCleanup()
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(optInUserKey, userId)
  } catch {}
}

export function clearPushOptInUser() {
  fallbackOptInUser = null
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(optInUserKey)
  } catch {}
}

export function markPendingPushSignOutCleanup() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(pendingSignOutCleanupKey, '1')
  } catch {}
}

export function hasPendingPushSignOutCleanup(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(pendingSignOutCleanupKey) === '1'
  } catch {
    return false
  }
}

export function clearPendingPushSignOutCleanup() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(pendingSignOutCleanupKey)
  } catch {}
}

export function setPushDeviceSubscribed(subscribed: boolean, forceNotify = false) {
  if (pushSubscribedState === subscribed && !forceNotify) return
  pushSubscribedState = subscribed
  pushRevisionState++
  try {
    getChannel()?.postMessage({ type: 'push-state', subscribed })
  } catch {}
  emitState()
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!browserNotificationsSupported()) return 'unsupported'
  const result = await window.Notification.requestPermission()
  if (result === 'granted') writeLocalEnabled(true)
  emitState()
  return result
}

// Displays a local notification using window.Notification, falling back to the service worker
// on platforms like Chrome for Android where `new Notification()` throws.
export async function showLocalNotification(
  title: string,
  options: NotificationOptions & { data?: { url?: string } },
  onClick?: () => void,
): Promise<boolean> {
  if (!isBrowserNotificationsEnabled()) return false
  try {
    const item = new window.Notification(title, options)
    if (onClick) {
      item.onclick = () => {
        window.focus()
        item.close()
        onClick()
      }
    }
    return true
  } catch {
    // Chrome for Android requires ServiceWorkerRegistration.showNotification().
    try {
      const registration = await navigator.serviceWorker?.getRegistration('/')
      if (!registration?.showNotification) return false
      await registration.showNotification(title, options)
      return true
    } catch {
      return false
    }
  }
}

export async function sendTestBrowserNotification(): Promise<boolean> {
  return showLocalNotification('Tsumiki', {
    body: 'Browser notifications are working.',
    icon: browserNotificationIcon,
    data: { url: '/settings#notifications' },
  })
}

export async function closeDisplayedNotifications(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (!registration?.getNotifications) return
    const items = await registration.getNotifications()
    for (const item of items) item.close()
  } catch {}
}

export function urlBase64ToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4)
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function keysMatch(
  existing: ArrayBuffer | null | undefined,
  expectedBase64Url: string,
): boolean {
  if (!existing) return false
  const a = new Uint8Array(existing)
  const b = urlBase64ToUint8Array(expectedBase64Url)
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function serializePushSubscription(
  subscription: PushSubscription,
): PushSubscriptionInput | null {
  const p256dh = subscription.getKey('p256dh')
  const auth = subscription.getKey('auth')
  if (!subscription.endpoint || !p256dh || !auth) return null
  return {
    endpoint: subscription.endpoint,
    p256dh: arrayBufferToBase64Url(p256dh),
    auth: arrayBufferToBase64Url(auth),
  }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    return null
  }
}

async function readyServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ?? (await registerServiceWorker())
    if (!reg) return null
    if (!navigator.serviceWorker.ready) return reg
    // Wait briefly for activation without hanging indefinitely if a test or browser mocks SW.
    const ready = await Promise.race([
      navigator.serviceWorker.ready.catch(() => reg),
      new Promise<ServiceWorkerRegistration>((resolve) =>
        window.setTimeout(() => resolve(reg), 3000),
      ),
    ])
    return ready ?? reg
  } catch {
    return null
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!pushNotificationsSupported()) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (!registration?.pushManager) return null
    return await registration.pushManager.getSubscription()
  } catch {
    return null
  }
}

export async function subscribeToPush(
  publicKey: string,
  options: { forceResubscribe?: boolean } = {},
): Promise<PushSubscriptionInput | null> {
  if (!pushNotificationsSupported()) return null
  const registration = await readyServiceWorker()
  if (!registration?.pushManager) return null
  const existing = await registration.pushManager.getSubscription()
  if (existing) {
    if (!options.forceResubscribe && keysMatch(existing.options?.applicationServerKey, publicKey)) {
      return serializePushSubscription(existing)
    }
    // Resubscribe when the VAPID key rotated or the server dropped the old endpoint (410/eviction).
    try {
      const removed = await existing.unsubscribe()
      if (!removed && options.forceResubscribe) return null
    } catch {
      if (options.forceResubscribe) return null
    }
  }
  const created = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  })
  return serializePushSubscription(created)
}

export async function unsubscribeBrowserPush(): Promise<{ endpoint: string | null; ok: boolean }> {
  const current = await getCurrentPushSubscription()
  if (!current) {
    setPushDeviceSubscribed(false)
    return { endpoint: null, ok: true }
  }
  const { endpoint } = current
  try {
    const ok = await current.unsubscribe()
    if (ok) setPushDeviceSubscribed(false)
    return { endpoint, ok }
  } catch {
    return { endpoint, ok: false }
  }
}

export async function unsubscribeFromPush(): Promise<string | null> {
  const { endpoint } = await unsubscribeBrowserPush()
  setPushDeviceSubscribed(false)
  return endpoint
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
    getChannel()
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
  const push = pushNotificationsSupported() ? '1' : '0'
  const ios = isIosNonStandalone() ? '1' : '0'
  const sub = pushSubscribedState ? '1' : '0'
  return `${permission}:${enabled ? '1' : '0'}:${push}:${ios}:${sub}:${pushRevisionState}`
}

const serverSnapshot = () => 'unsupported:0:0:0:0:0'

export function useBrowserNotificationState(): BrowserNotificationState {
  const raw = useSyncExternalStore(subscribeState, getStateSnapshot, serverSnapshot)
  const [permission, flag, push, ios, sub, rev] = raw.split(':') as [
    BrowserNotificationPermission,
    '0' | '1',
    '0' | '1',
    '0' | '1',
    '0' | '1',
    string,
  ]
  const enabled = flag === '1'
  const pushSubscribed = sub === '1'
  return {
    supported: permission !== 'unsupported',
    pushSupported: push === '1',
    iosNeedsInstall: ios === '1',
    permission,
    enabled,
    pushSubscribed,
    pushRevision: Number(rev) || 0,
    active: (permission === 'granted' && enabled) || pushSubscribed,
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

export function isNotificationShown(
  entry: Pick<BrowserNotificationEntry, 'id' | 'createdAt' | 'count'>,
  now = Date.now(),
): boolean {
  const key = `${entry.id}:${entry.createdAt}:${entry.count}`
  return loadShown(now).has(key)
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
    case 'snooze':
      body = entry.project ? `Snooze ended · ${entry.project}` : 'Snooze ended'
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
  entry: Pick<BrowserNotificationEntry, 'projectId' | 'issueId' | 'docId' | 'kind'> & {
    workspaceId?: string
  },
  includeWorkspace = false,
): string {
  const target = browserNotificationPath(entry)
  if (target.to === '/inbox') return '/inbox'
  const params = new URLSearchParams(target.search)
  if (includeWorkspace && entry.workspaceId) params.set('workspace', entry.workspaceId)
  return target.to + '?' + params
}
