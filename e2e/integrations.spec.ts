import { createServer } from 'node:http'
import { test, expect } from '@playwright/test'
import { register } from './passkey'
import { choose } from './select'

test('create an API key, use it at the advertised endpoint and revoke access', async ({
  page,
  request,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('link', { name: 'Notifications' }).click()
  await expect(page.getByLabel('Reminders · Inbox')).toBeChecked()
  await page.locator('header').getByRole('link', { name: 'Integrations' }).click()
  await page.getByRole('button', { name: 'New API key' }).click()
  await page.getByLabel('Key name').fill('CI')
  await page.getByRole('button', { name: 'Create key' }).click()
  const key = await page.getByLabel('API key', { exact: true }).inputValue()
  expect(key).toMatch(/^tsk_/)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.reload()
  await expect(page.getByText('CI', { exact: true })).toBeVisible()
  await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0)
  const endpoint = await page.getByLabel('Endpoint', { exact: true }).inputValue()
  const tools = () =>
    request.post(endpoint, {
      headers: { authorization: 'Bearer ' + key, accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', method: 'tools/list', id: 1 },
    })
  const reply = await tools()
  expect(reply.status()).toBe(200)
  expect(await reply.text()).toContain('list_projects')
  await page.getByRole('button', { name: 'Revoke CI' }).click()
  await page.getByRole('button', { name: 'Revoke access' }).click()
  await expect(page.getByText('No connections in this workspace.')).toBeVisible()
  expect((await tools()).status()).toBe(401)
})

test('manage a filtered Discord destination without revealing its URL', async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.goto('/settings/integrations')
  await page.getByRole('button', { name: 'Add destination' }).click()
  await page.getByLabel('Destination name').fill('Releases')
  await choose(
    page,
    page.getByRole('combobox', { name: 'Send notifications for' }),
    'Entire workspace',
  )
  await page
    .getByLabel('Discord webhook URL')
    .fill('https://discord.com/api/webhooks/1234/fake-token')
  await page.getByRole('checkbox', { name: 'Comments', exact: true }).check()
  await page.getByRole('button', { name: 'Save destination' }).click()
  await expect(page.getByText('Releases')).toBeVisible()
  await expect(page.getByText('Comments', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Discord webhook URL')).toHaveCount(0)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('Destination removed.')).toBeVisible()
})

test('add a Signal destination and send a test message through the gateway', async ({ page }) => {
  const received: unknown[] = []
  const gateway = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push({ path: req.url, ...JSON.parse(body) })
    res.writeHead(201).end()
  })
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve))
  try {
    const address = gateway.address()
    if (!address || typeof address === 'string') throw Error('Missing port')
    await register(page, crypto.randomUUID() + '@example.org')
    await page.goto('/settings/integrations')
    await page.getByRole('button', { name: 'Add destination' }).click()
    await page.getByLabel('Destination name').fill('Phone')
    await choose(page, page.getByRole('combobox', { name: 'Channel' }), 'Signal')
    await page.getByLabel('Signal gateway URL').fill('http://127.0.0.1:' + address.port)
    await page.getByLabel('Sender number').fill('0202 555 0100')
    await page.getByLabel('Recipient').fill('+1 202 555 0101')
    await page.getByRole('button', { name: 'Save destination' }).click()
    await expect(page.getByRole('alert')).toContainText('sender and recipient')
    await page.getByLabel('Sender number').fill('+1 202 555 0100')
    await page.getByRole('button', { name: 'Save destination' }).click()
    await expect(page.getByText('Personal · Signal · 127.0.0.1')).toBeVisible()
    await page.getByRole('button', { name: 'Send test' }).click()
    await expect(page.getByText('Test message sent.')).toBeVisible()
    expect(received).toEqual([
      expect.objectContaining({
        path: '/v2/send',
        number: '+12025550100',
        recipients: ['+12025550101'],
        message: expect.stringContaining('Test notification for Phone'),
      }),
    ])
    await page.goto('/settings#alerts')
    await expect(page.getByLabel('Mentions · Signal')).toBeChecked()
  } finally {
    gateway.closeAllConnections()
    gateway.close()
  }
})

test('notification preferences persist independently and unconfigured channels stay off', async ({
  page,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('link', { name: 'Notifications' }).click()
  const inbox = page.getByLabel('Mentions · Inbox')
  await expect(inbox).toBeChecked()
  for (const channel of ['Discord', 'Signal', 'Webhook']) {
    const box = page.getByLabel('Mentions · ' + channel)
    await expect(box).toBeDisabled()
    await expect(box).not.toBeChecked()
  }
  await inbox.uncheck()
  await page.getByRole('button', { name: 'Save notifications' }).click()
  await expect(page.getByText('Notifications saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Reminders · Inbox')).toBeChecked()
  await expect(inbox).not.toBeChecked()
})

test('private calendar works without a browser session until revoked', async ({
  page,
  request,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Create calendar link' }).click()
  const url = await page.getByLabel('Private calendar URL').inputValue()
  const feed = await request.get(url)
  expect(feed.headers()['content-type']).toContain('text/calendar')
  expect(await feed.text()).toContain('BEGIN:VCALENDAR')
  await page.reload()
  await expect(page.getByLabel('Private calendar URL')).toHaveCount(0)
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Revoke calendar link' }).click()
  await expect(page.getByRole('button', { name: 'Create calendar link' })).toBeVisible()
  expect((await request.get(url)).status()).toBe(404)
})
