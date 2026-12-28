import { expect, test } from '@playwright/test'
import { add, createProject } from './helpers'
import { register } from './passkey'

test.beforeEach(async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
})

test('opens workspace statistics from the workspace menu and filters by project and range', async ({
  page,
}) => {
  await createProject(page)
  await add(page, 'Build stats charts')

  await page.getByRole('button', { name: /Switch workspace/ }).click()
  await page.getByRole('menuitem', { name: 'Statistics' }).click()
  await expect(page).toHaveURL(/\/stats/)
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible()

  await expect(page.getByText('Open issues')).toBeVisible()
  await expect(page.getByText('Issue flow')).toBeVisible()
  await expect(page.getByText('Issues by status')).toBeVisible()
  await expect(page.getByText('Open work by priority')).toBeVisible()
  await expect(page.getByText('Activity by source')).toBeVisible()
  await expect(page.getByText('Docs & todos')).toBeVisible()

  // Toggle Flow / Cumulative and time ranges
  const flowGroup = page.getByRole('group', { name: 'Issue flow mode' })
  await flowGroup.getByRole('button', { name: 'Cumulative' }).click()
  await expect(page.getByText(/Cumulative created vs\. completed/)).toBeVisible()

  const rangeGroup = page.getByRole('group', { name: 'Time range' })
  await rangeGroup.getByRole('button', { name: '14d' }).click()
  await expect(page.getByText('Last 14 days')).toBeVisible()

  // Filter by clicking a project row in the Projects table
  const projectBtn = page.getByRole('table').getByRole('button', { name: /Website/ })
  await expect(projectBtn).toBeVisible()
  await projectBtn.click()
  await expect(page).toHaveURL(/\/stats\?project=/)
  await expect(projectBtn).toHaveAttribute('aria-pressed', 'true')

  // Clicking again clears the project filter
  await projectBtn.click()
  await expect(projectBtn).toHaveAttribute('aria-pressed', 'false')

  // Narrow viewport has no horizontal overflow even with charts and table
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('reaches statistics via keyboard shortcut and fits narrow viewports', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Search and commands' })).toBeEnabled()
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(page).toHaveURL('/stats')
  await expect(page.getByRole('heading', { name: 'Statistics', exact: true })).toBeVisible()
  await expect(
    page.getByText('Create a project or add a todo to start seeing workspace statistics.'),
  ).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
