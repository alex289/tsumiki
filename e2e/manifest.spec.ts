import { test, expect } from '@playwright/test'
test('the public manifest and home screen icons load without a session', async ({ request }) => {
  const page = await request.get('/')
  const html = await page.text()
  expect(html).toContain('href="/manifest.webmanifest"')
  expect(html).toContain('href="/icons/tsumiki-180.png"')
  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  const manifest = await response.json()
  expect(manifest).toMatchObject({
    name: 'Tsumiki',
    start_url: '/',
    display: 'standalone',
    icons: [{ sizes: '192x192' }, { sizes: '512x512' }],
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
})
