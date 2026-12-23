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

test('Shift+D changes the theme once and leaves typing alone', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.keyboard.press('Shift+d')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.goto('/settings')
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByLabel('Display name').click()
  await page.keyboard.press('Shift+D')
  await expect(page.getByLabel('Display name')).toHaveValue(/D/)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('heading', { name: 'Profile' }).click()
  await page.keyboard.press('Shift+d')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('settings sections are linkable and indicate the current section', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click()
  const sections = page.getByRole('navigation', { name: 'Settings sections' })
  for (const name of ['Workspace', 'Notifications', 'Integrations', 'Account']) {
    await sections.getByRole('link', { name }).click()
    await expect(sections.locator('[aria-current="page"]')).toHaveText(name)
  }
  await page.goto('/settings#reminders')
  await expect(page.getByRole('heading', { name: 'Default reminders' })).toBeVisible()
  await expect(sections.locator('[aria-current="page"]')).toHaveText('Notifications')
})

test('mobile account menu signs out from More', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: /Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('resize, collapse and restore the sidebar across pages and reloads', async ({ page }) => {
  const sidebar = page.getByRole('complementary')
  const handle = sidebar.getByRole('separator', { name: 'Resize sidebar' })
  await handle.press('End')
  await expect(sidebar).toHaveCSS('width', '400px')
  await handle.press('Home')
  await expect(sidebar).toHaveCSS('width', '200px')
  await handle.press('Enter')
  await expect(sidebar).toHaveCSS('width', '240px')
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + 5, 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 85, 200, { steps: 5 })
  await page.mouse.up()
  await expect(sidebar).toHaveCSS('width', '320px')
  await handle.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '312')
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(sidebar).toHaveCSS('width', '64px')
  await sidebar.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible()
  await page.reload()
  await expect(sidebar).toHaveCSS('width', '64px')
  await sidebar.getByRole('button', { name: /Switch workspace/ }).click()
  await expect(page.getByRole('menuitem', { name: 'Create workspace' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Display name').press('Control+b')
  await expect(sidebar).toHaveCSS('width', '64px')
  await page.getByRole('heading', { name: 'Profile' }).click()
  await page.keyboard.press('Control+b')
  await expect(sidebar).toHaveCSS('width', '312px')
  await handle.dblclick()
  await expect(sidebar).toHaveCSS('width', '240px')
})

test('the compact sidebar keeps the project menu available and mobile navigation independent', async ({
  page,
}) => {
  const sidebar = page.getByRole('complementary')
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  await sidebar.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Website')
  await page.getByLabel('Project key').fill('web')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
  await expect(sidebar).toHaveCSS('width', '64px')
  await sidebar.getByRole('button', { name: 'Switch project, Website' }).click()
  await expect(page.getByRole('menuitem', { name: 'New project' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(sidebar).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Switch project or workspace, Website/ }),
  ).toBeVisible()
})
