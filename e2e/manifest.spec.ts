import { test, expect } from '@playwright/test'
test('the public manifest, service worker and home screen icons load without a session @build', async ({
  request,
}) => {
  const page = await request.get('/')
  const html = await page.text()
  expect(html).toContain('href="/manifest.webmanifest"')
  expect(html).toContain('href="/icons/tsumiki-180.png"')
  expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"')
  expect(html).toContain('name="apple-mobile-web-app-title" content="Tsumiki"')
  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  const manifest = await response.json()
  expect(manifest).toMatchObject({
    name: 'Tsumiki',
    start_url: '/',
    display: 'standalone',
    icons: [{ sizes: '192x192' }, { sizes: '512x512' }, { sizes: '512x512', purpose: 'maskable' }],
  })
  for (const size of [180, 192, 512]) {
    const url = '/icons/tsumiki-' + size + '.png'
    if (size !== 180)
      expect(manifest.icons).toContainEqual({
        src: url,
        sizes: size + 'x' + size,
        type: 'image/png',
      })
    const result = await request.get(url)
    expect(result.headers()['content-type']).toContain('image/png')
    const bytes = await result.body()
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([size, size])
  }
  const sw = await request.get('/sw.js')
  expect(sw.ok()).toBe(true)
  expect(sw.headers()['content-type']).toContain('javascript')
  expect(sw.headers()['cache-control']).toContain('no-cache')
  expect(sw.headers()['x-content-type-options']).toBe('nosniff')
  const script = await sw.text()
  expect(script).toContain("addEventListener('push'")
  expect(script).toContain("addEventListener('notificationclick'")
})
