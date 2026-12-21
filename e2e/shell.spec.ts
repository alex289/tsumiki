import { expect, test } from '@playwright/test'
import { register } from './passkey'

test.beforeEach(async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
})

test('renders Tsumiki with the bundled UI font', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Tsumiki')
  await expect(page.getByRole('heading', { name: 'Board' })).toHaveCSS(
    'font-family',
    /Geist Variable/,
  )
})

test('renders in English regardless of the browser language', async ({ request }) => {
  const response = await request.get('/', { headers: { 'accept-language': 'de-AT,en;q=0.5' } })
  expect(await response.text()).toContain('lang="en"')
})

test('navigates through every desktop page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Create project', exact: true })).toBeVisible()
  const sidebar = page.getByRole('complementary')
  await expect(sidebar).toHaveCSS('width', '240px')
  for (const name of ['My issues', 'Inbox', 'Todos', 'Issues', 'Docs', 'Settings', 'Board']) {
    const link = sidebar.getByRole('link', { name, exact: true })
    await link.click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(link).toHaveAttribute('aria-current', 'page')
  }
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(page).toHaveURL(/\/issues$/)
})

test('filters and opens a page using the keyboard', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Search/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Control+k')
  await expect(dialog).toBeVisible()
  await page.keyboard.type('docs')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/docs$/)
  await expect(dialog).toBeHidden()
})

test('supports the system theme and remembers a manual override', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass('dark')
  await page.getByRole('button', { name: 'Toggle dark mode' }).click()
  await expect(page.locator('html')).not.toHaveClass('dark')
  await page.reload()
  await expect(page.locator('html')).not.toHaveClass('dark')
})

test('keeps navigation in reach on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Create project', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Inbox' }).click()
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible()
})
test('profile theme controls server HTML, refreshes the cookie and follows system changes', async ({
  page,
}) => {
  await page.goto('/settings')
  const theme = page.getByRole('group', { name: 'Theme' })
  await theme.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.context().clearCookies({ name: 'tsumiki-theme' })
  const response = await page.reload()
  expect(await response!.text()).toMatch(/<html[^>]+class="dark"/)
  expect((await page.context().cookies()).find((c) => c.name === 'tsumiki-theme')?.value).toBe(
    'dark',
  )
  await theme.getByRole('button', { name: 'System' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveClass('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).not.toHaveClass('dark')
})
test('a missing page gives a safe way back to the board', async ({ page }) => {
  const response = await page.goto('/not-a-page')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to board' }).click()
  await expect(page.getByRole('heading', { name: 'Board' })).toBeVisible()
})
