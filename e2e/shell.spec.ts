import { expect, test } from '@playwright/test'

test('renders Tsumiki with the bundled UI font', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Tsumiki')
  await expect(page.getByRole('heading', { name: 'Tsumiki' })).toHaveCSS(
    'font-family',
    /Geist Variable/,
  )
})

test('renders in English regardless of the browser language', async ({ request }) => {
  const response = await request.get('/', { headers: { 'accept-language': 'de-AT,en;q=0.5' } })
  expect(await response.text()).toContain('lang="en"')
})
