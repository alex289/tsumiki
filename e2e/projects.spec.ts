import { test, expect, type Page } from '@playwright/test'
import { register } from './passkey'

async function createProject(page: Page) {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Website')
  await page.getByLabel('Project key').fill('web')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
}
async function createIssue(page: Page, title: string) {
  await page.getByRole('button', { name: 'New issue' }).click()
  await page.getByLabel('Issue title').fill(title)
  await page.getByLabel('Description').fill('**Ready** to test.')
  await page.getByLabel('Story points').fill('3')
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByText(title, { exact: true })).toBeVisible()
}
test('dragging a card persists its status', async ({ page }) => {
  test.setTimeout(60000)
  await createProject(page)
  await createIssue(page, 'Check the links')
  const todo = page.getByRole('region', { name: 'Todo' })
  const review = page.getByRole('region', { name: 'Review' })
  const done = page.getByRole('button', { name: /Done 0/ })
  await expect(done).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: /Cancelled 0/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  const start = (await todo.getByRole('button', { name: /WEB-1/ }).boundingBox())!
  const end = (await review.boundingBox())!
  await page.mouse.move(start.x + 25, start.y + 25)
  await page.mouse.down()
  await page.mouse.move(end.x + 60, end.y + 100, { steps: 24 })
  await page.mouse.up()
  await expect(review.getByText('WEB-1')).toBeVisible()
  await page.reload()
  await expect(review.getByText('WEB-1')).toBeVisible()
})
