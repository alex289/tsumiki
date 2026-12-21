import { test, expect } from '@playwright/test'
import { register } from './passkey'
test('add, edit, complete and reopen a todo', async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('link', { name: 'Todos', exact: true }).click()
  const add = page.getByLabel('New todo', { exact: true })
  await add.fill('Check backup')
  await add.press('Enter')
  await page.getByRole('button', { name: 'Check backup' }).click()
  await page.getByLabel('Due date', { exact: true }).fill('2099-04-04')
  await page.getByRole('button', { name: 'Save todo' }).click()
  await expect(page.getByRole('heading', { name: 'Later 1' })).toBeVisible()
  const check = page.getByRole('checkbox', { name: 'Complete Check backup' })
  await check.check()
  await page.getByText('Completed · 1').click()
  await check.uncheck()
  await expect(page.getByRole('heading', { name: 'Later 1' })).toBeVisible()
})
