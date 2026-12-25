import { expect, test } from '@playwright/test'

test('health endpoint checks SQLite and exposes no configuration', async ({ request }) => {
  const response = await request.get('/api/health')
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('no-store')
  expect(await response.json()).toEqual({ status: 'ok' })
})

test('pages refuse framing and anonymous requests cannot send large bodies', async ({
  request,
}) => {
  const page = await request.get('/')
  expect(page.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(page.headers()['x-content-type-options']).toBe('nosniff')
  const data = Buffer.alloc(300 * 1024, 'a')
  const headers = { 'content-type': 'application/json' }
  // The refusal arrives before the whole body is sent. The proxy of the development server
  // sometimes reports that as an error of its own.
  await expect(async () => {
    const response = await request.post('/api/auth/sign-out', { data, headers })
    expect(response.status()).toBe(413)
  }).toPass({ timeout: 10000 })
})
