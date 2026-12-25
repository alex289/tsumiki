import { expect, type Page } from '@playwright/test'
import { register } from './passkey'

export async function createProject(page: Page, name = 'Website', key = 'web') {
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill(name)
  await page.getByLabel('Project key').fill(key)
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
}
export async function startProject(page: Page) {
  await register(page, crypto.randomUUID() + '@example.org')
  await createProject(page)
}

// Creates an issue or a todo with the one-line entry.
export async function add(page: Page, text: string) {
  await page.keyboard.press('c')
  const entry = page.getByRole('textbox', { name: 'New issue or todo' })
  await entry.fill(text)
  await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeEnabled()
  await entry.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
// Continues from the one-line entry in the full issue form.
export async function openIssueForm(page: Page, title: string) {
  await page.keyboard.press('c')
  await page.getByRole('textbox', { name: 'New issue or todo' }).fill(title)
  await page.getByRole('button', { name: 'More fields' }).click()
  await expect(page.getByLabel('Issue title')).toHaveValue(title)
}
export async function openAccountPage(page: Page, item: string) {
  await page.getByRole('button', { name: /Account menu/ }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
export const details = (page: Page) =>
  page.getByRole('complementary', { name: 'Details', exact: true })
// One field of the issue or todo that is open, for example "Labels".
export const property = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp('^' + name + ': ') })
// The popover for the due date, reminders and repetition in the side panel.
export async function openSchedule(page: Page, title: string) {
  if (!(await details(page).isVisible()))
    await page.getByRole('link', { name: title, exact: true }).click()
  await property(page, 'Reminders').click()
}
