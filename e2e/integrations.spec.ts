import { test, expect } from '@playwright/test'
import { register } from './passkey'

test('create an API key, use it at the advertised endpoint and revoke access', async ({
  page,
  request,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.goto('/settings')
  await page.getByRole('link', { name: 'Integrations' }).click()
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
