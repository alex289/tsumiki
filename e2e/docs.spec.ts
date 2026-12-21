import { expect, test, type Page } from '@playwright/test'
import { register } from './passkey'

async function project(page: Page) {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Website')
  await page.getByLabel('Project key').fill('WEB')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
}
async function createDoc(page: Page, title: string, folder?: string) {
  await page.getByRole('button', { name: 'New doc', exact: true }).click()
  await page.getByLabel('Doc title').fill(title)
  if (folder) await page.getByLabel('Parent folder').selectOption({ label: folder })
  await page.getByRole('button', { name: 'Create doc', exact: true }).click()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  return page.getByRole('textbox', { name: 'Document Markdown' })
}
test('docs autosave in folders and flush before navigation', async ({ page }) => {
  await project(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByLabel('Folder name').fill('Architecture')
  await page.getByRole('button', { name: 'Create folder' }).click()
  const editor = await createDoc(page, 'Roadmap', 'Architecture')
  await editor.click()
  await page.keyboard.type('# First draft')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.keyboard.type(' updated')
  await page.getByRole('link', { name: 'Issues', exact: true }).click()
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('link', { name: 'Roadmap' }).click()
  await expect(editor).toContainText('First draft updated')
})

test('preview renders the local draft and keeps executable Markdown inactive', async ({ page }) => {
  await project(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Guide')
  await editor.click()
  await page.keyboard.insertText(
    '# Welcome\n\n**Example** [unsafe](javascript:alert(1))\n\n<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>',
  )
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const article = page.getByRole('article', { name: 'Document preview' })
  await expect(article.getByRole('heading', { name: 'Welcome' })).toBeVisible()
  await expect(article.locator('strong')).toHaveText('Example')
  await expect(article.locator('script,img,[href^="javascript:"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(editor).toContainText('**Example**')
})
test('autocomplete inserts Markdown and preview opens the issue with its status', async ({
  page,
}) => {
  await project(page)
  await page.getByRole('button', { name: 'New issue' }).click()
  await page.getByLabel('Issue title').fill('Publish launch notes')
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByText('WEB-1')).toBeVisible()
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Launch plan')
  await editor.click()
  await page.keyboard.type('Track [[WEB-')
  await expect(page.getByRole('option', { name: /Publish launch notes/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(editor).toContainText('[[WEB-1]]')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const chip = page.getByRole('link', { name: /WEB-1.*Publish launch notes/ })
  await expect(chip).toContainText('Todo')
  await chip.click()
  await expect(page.getByRole('heading', { name: 'Publish launch notes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Linked docs · 1' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Launch plan/ })).toBeVisible()
})
test('a renamed doc updates its referring Markdown and backlink', async ({ page }) => {
  await project(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await createDoc(page, 'Guide')
  const editor = await createDoc(page, 'Notes')
  await editor.click()
  await page.keyboard.type('Read [[Gui')
  await page.getByRole('option', { name: /Guide/ }).click()
  await expect(editor).toContainText('[[Guide]]')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Rename or move Guide' }).click()
  await page.getByLabel('Doc title').fill('Manual')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(editor).toContainText('[[Manual]]')
  await page.getByRole('link', { name: 'Manual', exact: true }).click()
  await expect(
    page
      .getByRole('complementary', { name: 'Document details' })
      .getByRole('link', { name: /Notes/ }),
  ).toBeVisible()
})
