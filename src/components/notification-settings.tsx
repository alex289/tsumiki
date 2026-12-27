import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { channels, channelLabels, enabled, groups, groupLabels } from '../lib/notifications'
import { managePush, preferences } from '../lib/notification-api'
import {
  clearPushOptInUser,
  getCurrentPushSubscription,
  notifyBrowserNotificationPreferencesChanged,
  readPushOptInUser,
  requestBrowserNotificationPermission,
  sendTestBrowserNotification,
  serializePushSubscription,
  setBrowserNotificationsEnabled,
  setPushDeviceSubscribed,
  setPushOptInUser,
  subscribeToPush,
  unsubscribeFromPush,
  useBrowserNotificationState,
} from '../lib/browser-notifications'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'

type PushState = {
  publicKey: string
  count: number
  registered: boolean
  lastError: string | null
}

export function NotificationSettings({
  workspaceId,
  userId,
}: {
  workspaceId: string
  userId: string
}) {
  const [view, setView] = useState<Awaited<ReturnType<typeof preferences>>>()
  const [state, setState] = useState<'ready' | 'saving' | 'failed' | 'saved'>('ready')
  const [push, setPush] = useState<PushState | null>(null)
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pushNotice, setPushNotice] = useState<{ text: string; error?: boolean }>()
  const browser = useBrowserNotificationState()

  // Load saved notification preferences only on workspace change so push status updates
  // never overwrite unsaved checkbox edits in the form (N-4).
  useEffect(() => {
    let cancelled = false
    preferences({ data: { workspaceId } }).then(
      (result) => {
        if (!cancelled) setView(result)
      },
      () => {
        if (!cancelled) setState('failed')
      },
    )
    return () => {
      cancelled = true
    }
  }, [workspaceId])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const current = await getCurrentPushSubscription()
      const currentEndpoint = current
        ? (serializePushSubscription(current)?.endpoint ?? null)
        : null
      const status = await managePush({
        data: {
          action: 'status',
          workspaceId,
          ...(currentEndpoint ? { endpoint: currentEndpoint } : {}),
        },
      }).catch(() => null)
      if (cancelled) return
      if (status && !('error' in status)) {
        setPush(status)
        if (currentEndpoint && status.registered && !status.lastError) {
          setEndpoint(currentEndpoint)
          setPushDeviceSubscribed(true)
        } else if (currentEndpoint && status.registered && status.lastError) {
          // Subscription is rejected by the push service; keep SSE fallback active until re-enabled.
          setEndpoint(currentEndpoint)
          setPushDeviceSubscribed(false)
        } else {
          // Never auto-register an existing browser subscription for a different account.
          if (currentEndpoint && readPushOptInUser() !== userId) {
            await unsubscribeFromPush().catch(() => null)
          }
          setEndpoint(null)
          setPushDeviceSubscribed(false)
        }
      } else {
        setEndpoint(null)
        setPushDeviceSubscribed(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [workspaceId, userId, browser.pushRevision])

  async function refreshPreferences() {
    const updated = await preferences({ data: { workspaceId } }).catch(() => null)
    if (updated) setView((prev) => (prev ? { ...prev, configured: updated.configured } : updated))
  }

  async function enableNotifications() {
    setBusy(true)
    setPushNotice(undefined)
    try {
      const permission =
        browser.permission === 'granted' ? 'granted' : await requestBrowserNotificationPermission()
      if (permission !== 'granted') return
      setBrowserNotificationsEnabled(true)
      if (browser.pushSupported) {
        let key = push?.publicKey
        if (!key) {
          const status = await managePush({ data: { action: 'status', workspaceId } })
          if (!('error' in status)) {
            setPush(status)
            key = status.publicKey
          }
        }
        if (key) {
          try {
            const subscription = await subscribeToPush(key, {
              forceResubscribe: !push?.registered || !!push?.lastError,
            })
            if (subscription) {
              const saved = await managePush({
                data: { action: 'subscribe', workspaceId, subscription },
              })
              if ('error' in saved) {
                setPushDeviceSubscribed(false)
                setPushNotice({ text: saved.error, error: true })
              } else {
                setPushOptInUser(userId)
                setPush(saved)
                setEndpoint(subscription.endpoint)
                setPushDeviceSubscribed(saved.registered && !saved.lastError, true)
                await refreshPreferences()
              }
            }
          } catch {
            // Fall back cleanly to open-tab notifications when the browser's push service is unavailable.
            setPushDeviceSubscribed(false)
            setPushNotice({
              text: 'Push service unavailable in this browser; using open-tab notifications instead.',
            })
          }
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function disableNotifications() {
    setBusy(true)
    setPushNotice(undefined)
    try {
      clearPushOptInUser()
      const removed = (await unsubscribeFromPush()) ?? endpoint
      setEndpoint(null)
      setBrowserNotificationsEnabled(false)
      if (removed) {
        const result = await managePush({
          data: { action: 'unsubscribe', workspaceId, endpoint: removed },
        })
        if (!('error' in result)) {
          setPush(result)
          await refreshPreferences()
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function sendTest() {
    setBusy(true)
    setPushNotice(undefined)
    try {
      if (endpoint && browser.pushSubscribed) {
        const result = await managePush({ data: { action: 'test', workspaceId, endpoint } })
        if ('error' in result) {
          setPushNotice({ text: result.error, error: true })
          const status = await managePush({
            data: { action: 'status', workspaceId, endpoint },
          }).catch(() => null)
          if (status && !('error' in status)) {
            setPush(status)
            if (!status.registered || status.lastError) {
              if (!status.registered) setEndpoint(null)
              setPushDeviceSubscribed(false)
            }
          }
          await refreshPreferences()
        } else {
          setPush(result)
          setPushNotice({ text: 'Test push notification sent.' })
        }
      } else {
        const shown = await sendTestBrowserNotification()
        if (!shown) {
          setPushNotice({ text: 'Could not display a browser notification.', error: true })
        }
      }
    } finally {
      setBusy(false)
    }
  }

  const deviceActive =
    browser.pushSubscribed || (browser.permission === 'granted' && browser.enabled)
  const canRestorePush =
    browser.pushSupported &&
    !browser.pushSubscribed &&
    !browser.iosNeedsInstall &&
    browser.permission !== 'denied'
  const otherDevices = Math.max(0, (push?.count ?? 0) - (browser.pushSubscribed ? 1 : 0))

  function description() {
    if (browser.iosNeedsInstall)
      return 'On iPhone and iPad, add Tsumiki to your Home Screen from the Share menu to enable push notifications.'
    if (!browser.supported) return 'This browser does not support notifications.'
    if (browser.permission === 'denied')
      return 'Browser notifications are blocked in your browser settings.'
    if (browser.pushSubscribed) {
      const total = push?.count ?? 1
      return total > 1
        ? `Push notifications are on for this device, even when Tsumiki is closed · ${total} devices total.`
        : 'Push notifications are on for this device, even when Tsumiki is closed.'
    }
    if (browser.permission === 'granted' && browser.enabled)
      return 'Desktop notifications are on while Tsumiki is open in this browser.'
    const suffix =
      otherDevices > 0
        ? ` Active on ${otherDevices} other ${otherDevices === 1 ? 'device' : 'devices'}.`
        : ''
    if (browser.pushSupported)
      return 'Receive push notifications on this device, even when Tsumiki is closed.' + suffix
    return 'Show desktop notifications while Tsumiki is open in this browser.' + suffix
  }

  return (
    <>
      <p className="text-sm text-subtle">
        These settings apply across your workspaces. Add a personal destination in{' '}
        <Link to="/settings/integrations" className="underline">
          Integrations
        </Link>{' '}
        to enable external delivery.
      </p>
      <div className="grid gap-2 rounded-lg border bg-muted/50 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">Browser notifications</p>
            <p className="text-xs text-subtle">{description()}</p>
          </div>
          {!browser.iosNeedsInstall &&
            browser.supported &&
            browser.permission !== 'denied' &&
            !deviceActive && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void enableNotifications()}
              >
                {browser.permission === 'granted' ? 'Turn on' : 'Enable browser notifications'}
              </Button>
            )}
          {deviceActive && (
            <div className="flex flex-wrap items-center gap-2">
              {canRestorePush && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void enableNotifications()}
                >
                  Enable push
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void sendTest()}
              >
                Send test notification
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={true}
                disabled={busy}
                onClick={() => void disableNotifications()}
              >
                Turn off
              </Button>
            </div>
          )}
        </div>
        {push?.lastError && !pushNotice && (
          <p role="alert" className="text-xs text-destructive">
            {push.lastError}
          </p>
        )}
        {pushNotice &&
          (pushNotice.error ? (
            <p role="alert" className="text-xs text-destructive">
              {pushNotice.text}
            </p>
          ) : (
            <output className="text-xs text-subtle">{pushNotice.text}</output>
          ))}
      </div>
      {view && (
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            setState('saving')
            preferences({ data: { workspaceId, settings: view.settings } }).then(
              (result) => {
                setView(result)
                setState('saved')
                notifyBrowserNotificationPreferencesChanged()
              },
              () => setState('failed'),
            )
          }}
        >
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-auto px-0 pb-2 text-subtle" scope="col">
                  Event
                </TableHead>
                {channels.map((channel) => (
                  <TableHead
                    key={channel}
                    scope="col"
                    className="h-auto px-1 pb-2 text-center text-xs text-subtle"
                  >
                    {channelLabels[channel]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => (
                <TableRow key={group} className="hover:bg-transparent">
                  <TableCell className="px-0 py-2 font-normal whitespace-normal" scope="row">
                    {groupLabels[group]}
                  </TableCell>
                  {channels.map((channel) => {
                    const available =
                      channel === 'browser'
                        ? deviceActive || view.configured.includes('browser')
                        : view.configured.includes(channel)
                    return (
                      <TableCell key={channel} className="py-2 text-center">
                        <div className="inline-flex justify-center">
                          <Checkbox
                            aria-label={groupLabels[group] + ' · ' + channelLabels[channel]}
                            disabled={!available || state === 'saving'}
                            checked={available && enabled(view.settings, channel, group)}
                            onCheckedChange={(checked) => {
                              setState('ready')
                              setView({
                                ...view,
                                settings: {
                                  ...view.settings,
                                  [channel]: {
                                    ...view.settings[channel],
                                    [group]: checked,
                                  },
                                },
                              })
                            }}
                          />
                        </div>
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={state === 'saving'}>
              Save notifications
            </Button>
            {state === 'saved' && (
              <output className="text-xs text-subtle">Notifications saved</output>
            )}
          </div>
        </form>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          Could not load or save notification settings. Reload and try again.
        </p>
      )}
    </>
  )
}
