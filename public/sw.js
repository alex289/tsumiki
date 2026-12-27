// Tsumiki service worker: handles Web Push notifications and offline navigation fallback.
// Authenticated API responses and user content are never cached.

const offlineHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tsumiki — Offline</title>
<style>
  :root { color-scheme: light dark; }
  body {
    margin: 0;
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 1.5rem;
    font-family: system-ui, -apple-system, sans-serif;
    background: #fcfcfd;
    color: #18181b;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #09090b; color: #fafafa; }
    p { color: #a1a1aa; }
    button { background: #fafafa; color: #09090b; }
  }
  main { max-width: 24rem; text-align: center; }
  h1 { font-size: 1.125rem; font-weight: 600; margin: 0 0 0.5rem; }
  p { font-size: 0.875rem; color: #52525b; margin: 0 0 1.25rem; line-height: 1.5; }
  button {
    border: 0;
    border-radius: 8px;
    padding: 0.5rem 1rem;
    font-size: 0.875rem;
    font-weight: 500;
    background: #18181b;
    color: #ffffff;
    cursor: pointer;
  }
</style>
</head>
<body>
<main>
  <h1>You are offline</h1>
  <p>Tsumiki needs a connection to load your workspace.</p>
  <button type="button" onclick="location.reload()">Try again</button>
</main>
</body>
</html>`

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(offlineHtml, {
          status: 503,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    ),
  )
})

function hasControlChar(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function safePath(value) {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.includes('\\') ||
    hasControlChar(value)
  ) {
    return '/inbox'
  }
  try {
    const parsed = new URL(value, self.location.origin)
    if (parsed.origin !== self.location.origin) return '/inbox'
    const resolved = parsed.pathname + parsed.search + parsed.hash
    if (!resolved.startsWith('/') || resolved.startsWith('//')) return '/inbox'
    return resolved
  } catch {
    return '/inbox'
  }
}

function normalizedParams(url) {
  const entries = []
  for (const [k, v] of url.searchParams.entries()) {
    // Deep links carry workspace= for switching, which the app strips once loaded.
    if (k === 'workspace') continue
    entries.push([k, v])
  }
  entries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
  return JSON.stringify(entries)
}

function sameTarget(clientUrl, targetUrl) {
  try {
    const current = new URL(clientUrl)
    return (
      current.origin === targetUrl.origin &&
      current.pathname === targetUrl.pathname &&
      normalizedParams(current) === normalizedParams(targetUrl)
    )
  } catch {
    return false
  }
}

self.addEventListener('push', (event) => {
  if (!event.data) return
  let data = {}
  try {
    data = event.data.json()
  } catch {
    data = { title: 'Tsumiki', body: event.data.text() }
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Tsumiki'
  const body = typeof data.body === 'string' ? data.body : ''
  const url = safePath(data.url)
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined
  const options = {
    body,
    icon: '/icons/tsumiki-192.png',
    badge: '/icons/tsumiki-192.png',
    data: { url },
  }
  if (tag) {
    options.tag = tag
    if (data.renotify === true) options.renotify = true
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = safePath(event.notification.data && event.notification.data.url)
  const target = new URL(path, self.location.origin)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const sameOrigin = list.filter((client) => {
        try {
          return new URL(client.url).origin === self.location.origin
        } catch {
          return false
        }
      })
      // Prefer a tab already showing this target so unsaved drafts elsewhere stay intact.
      const exact = sameOrigin.find((client) => sameTarget(client.url, target))
      if (exact && 'focus' in exact) {
        try {
          await exact.focus()
          return
        } catch {}
      }
      // Open a new window instead of navigating an unrelated tab that may hold unsaved input.
      if (self.clients.openWindow) {
        try {
          await self.clients.openWindow(target.href)
          return
        } catch {}
      }
      for (const client of sameOrigin) {
        if ('focus' in client) {
          try {
            await client.focus()
            if ('navigate' in client) {
              await client.navigate(target.href)
              return
            }
          } catch {}
        }
      }
    }),
  )
})

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const key =
        event.oldSubscription &&
        event.oldSubscription.options &&
        event.oldSubscription.options.applicationServerKey
      if (key && self.registration.pushManager) {
        try {
          await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          })
        } catch {}
      }
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of list) {
        try {
          client.postMessage({ type: 'tsumiki-push-changed' })
        } catch {}
      }
    })(),
  )
})
