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
  await page.getByLabel('Comment', { exact: true }).fill('Coordinate announcements')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await expect(page.getByText('Coordinate announcements')).toBeVisible()
  await page.keyboard.press('Meta+k')
  const palette = page.getByRole('dialog', { name: 'Search pages' })
  const input = palette.getByRole('combobox', { name: 'Search pages' })
  await input.fill('launch')
  await expect(palette.getByRole('option', { name: /WEB-1.*Publish launch notes/ })).toBeVisible()
  await palette.getByRole('option', { name: /Launch plan/ }).click()
  await expect(editor).toContainText('[[WEB-1]]')
  await editor.click()
  await page.keyboard.press('Control+k')
  await input.fill('announc')
  await expect(palette.getByRole('option', { name: /Coordinate announcements/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#comment-/)
  await expect(page.locator('[aria-current="location"][id^="comment-"]')).toContainText(
    'Coordinate announcements',
  )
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

test('editor text survives typing c and opening search mid-line', async ({ page }) => {
  await project(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Keyboard')
  await editor.click()
  await page.keyboard.type('code')
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog', { name: 'Search pages' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor).toContainText('code')
})

test('Mermaid loads only for preview, follows the theme and preserves invalid source', async ({
  page,
}) => {
  test.setTimeout(60000)
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('mermaid')) requests.push(req.url())
  })
  await project(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Flow')
  await editor.click()
  await page.keyboard.insertText(
    '~~~mermaid\nflowchart LR\nA-->B\n~~~\n\n~~~mermaid\nbad syntax\n~~~',
  )
  expect(requests).toHaveLength(0)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const image = page.getByRole('img', { name: 'Mermaid diagram' })
  await expect(image).toBeVisible({ timeout: 20000 })
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await expect(page.getByRole('alert')).toContainText('Could not render')
  await expect(page.locator('pre')).toContainText('bad syntax')
  const original = await image.getAttribute('src')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(async () => await image.getAttribute('src')).not.toBe(original)
  await page.getByRole('button', { name: 'Source', exact: true }).click()
  await expect(page.locator('pre').first()).toContainText('A-->B')
})
