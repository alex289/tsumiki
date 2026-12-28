import { expect, test, type Page } from '@playwright/test'
import { add, createProject, details, startProject } from './helpers'
import { choose } from './select'

async function createDoc(page: Page, title: string, folder?: string) {
  await page.getByRole('button', { name: 'New doc', exact: true }).click()
  await page.getByLabel('Doc title').fill(title)
  if (folder) await choose(page, page.getByRole('combobox', { name: 'Parent folder' }), folder)
  await page.getByRole('button', { name: 'Create doc', exact: true }).click()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  return page.getByRole('textbox', { name: 'Document Markdown' })
}
test('docs autosave in folders and flush before navigation', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByLabel('Folder name').fill('Architecture')
  await page.getByRole('button', { name: 'Create folder' }).click()
  const editor = await createDoc(page, 'Roadmap', 'Architecture')
  await editor.click()
  await page.keyboard.type('# First draft')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.keyboard.type(' updated')
  await page.getByRole('main').getByRole('link', { name: 'Website', exact: true }).click()
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await expect(page.getByRole('complementary').getByText('Roadmap')).toHaveCount(0)
  await page.getByRole('main').getByRole('link', { name: 'Roadmap' }).click()
  await expect(editor).toContainText('First draft updated')
})

test('preview renders the local draft and keeps executable Markdown inactive', async ({ page }) => {
  await startProject(page)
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
  await startProject(page)
  await add(page, 'Publish launch notes')
  await expect(page.getByText('WEB-1')).toBeVisible()
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Launch plan')
  await editor.click()
  await page.keyboard.type('Track [[WEB-')
  await expect(page.getByRole('option', { name: /Publish launch notes/ })).toBeVisible()
  // CodeMirror ignores keys right after the list opens, so that it cannot steal one by accident.
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await expect(editor).toContainText('[[WEB-1]]')
  await page.keyboard.type(' and `[[WEB-1]]`')
  // Only what the preview shows as a link opens from the editor.
  await editor
    .getByText('[[WEB-1]]')
    .last()
    .click({ modifiers: ['ControlOrMeta'] })
  await expect(details(page)).toHaveCount(0)
  await editor.locator('.cm-line').click({
    modifiers: ['ControlOrMeta'],
    position: { x: 90, y: 10 },
  })
  await expect(details(page)).toBeVisible()
  await page.getByRole('button', { name: 'Close details' }).click()
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const chip = page.getByRole('link', { name: /WEB-1.*Publish launch notes/ })
  await expect(chip).toContainText('Todo')
  await chip.click()
  const issue = details(page)
  await expect(issue.getByRole('textbox', { name: 'Title' })).toHaveValue('Publish launch notes')
  await expect(issue.getByRole('heading', { name: 'Linked docs · 1' })).toBeVisible()
  await expect(issue.getByRole('link', { name: /Launch plan/ })).toBeVisible()
  await page.getByLabel('Comment', { exact: true }).fill('Coordinate announcements')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await expect(page.getByText('Coordinate announcements')).toBeVisible()
  await page.keyboard.press('Meta+k')
  const palette = page.getByRole('dialog', { name: 'Search and commands' })
  const input = palette.getByRole('combobox', { name: 'Search or run a command' })
  await input.fill('launch')
  await expect(palette.getByRole('option', { name: /WEB-1.*Publish launch notes/ })).toBeVisible()
  await palette.getByRole('option', { name: /Launch plan/ }).click()
  // The document stayed open in preview mode next to the issue.
  await expect(issue).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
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
test('the editor suggests issues after # and people after @, but not for headings', async ({
  page,
}) => {
  await startProject(page)
  await add(page, 'Publish launch notes')
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Launch plan')
  await editor.click()
  await page.keyboard.type('#')
  await page.waitForTimeout(300)
  await expect(page.getByRole('option')).toHaveCount(0)
  await page.keyboard.type(' Plan #publish')
  await expect(page.getByRole('option', { name: /Publish launch notes/ })).toBeVisible()
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await page.keyboard.type(' @tes')
  await expect(page.getByRole('option', { name: /Tester/ })).toBeVisible()
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await page.keyboard.type('done')
  await expect(editor).toContainText('# Plan [[WEB-1]] @Tester done')
})
test('a renamed doc updates its referring Markdown and backlink', async ({ page }) => {
  await startProject(page)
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
      .getByRole('link', { name: 'Doc Notes', exact: true }),
  ).toBeVisible()
})

test('editor text survives typing c and opening search mid-line', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Keyboard')
  await editor.click()
  await page.keyboard.type('code')
  await page.keyboard.press('Home')
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog', { name: 'Search and commands' })).toBeVisible()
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
  await startProject(page)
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

test('sketch editor saves and reopens embedded drawings', async ({ page }) => {
  test.setTimeout(90000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'New sketch' }).click()
  await page.getByLabel('Sketch name').fill('Flow')
  const save = page.getByRole('button', { name: 'Save sketch' })
  await expect(save).toBeEnabled({ timeout: 30000 })
  const canvas = page.locator('.excalidraw canvas.interactive')
  await canvas.click()
  await page.keyboard.press('r')
  await page.mouse.move(350, 310)
  await page.mouse.down()
  await page.mouse.move(520, 490, { steps: 10 })
  await page.mouse.up()
  await save.click({ timeout: 8000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const editor = await createDoc(page, 'Guide')
  await editor.click()
  await page.keyboard.insertText('![[Flow.excalidraw]]')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const image = page.getByRole('img', { name: 'Flow.excalidraw' })
  await expect(image).toBeVisible()
  expect(decodeURIComponent((await image.getAttribute('src')) ?? '')).toMatch(/<(path|rect)/)
  const treeItem = page
    .getByRole('navigation', { name: 'Document tree' })
    .getByRole('button', { name: 'Flow.excalidraw' })
  await treeItem.click()
  await expect(save).toBeEnabled()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Saving in the embed makes the revision last seen from the tree stale.
  await image.click()
  await expect(save).toBeEnabled()
  await save.click({ timeout: 8000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // A smaller window hides the preview of a split view, but not a sketch opened from it.
  await page.setViewportSize({ width: 1700, height: 720 })
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await image.click()
  await expect(save).toBeEnabled()
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(
    page.getByRole('button', { name: 'Split', exact: true, includeHidden: true }),
  ).toHaveCount(0)
  await expect(save).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('article', { name: 'Document preview' })).toHaveCount(0)
  await treeItem.click()
  await expect(save).toBeEnabled()
  await save.click({ timeout: 8000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('vault download can be imported in a second project and refuses conflicting files', async ({
  page,
}) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Outline')
  await editor.click()
  await page.keyboard.insertText('Original body')
  await page.getByRole('button', { name: 'Vault' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export ZIP' }).click()
  const path = await (await download).path()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Second')
  await page.getByLabel('Project key').fill('SEC')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'Vault' }).click()
  const upload = page.getByLabel('Import ZIP')
  await upload.setInputFiles(path)
  await expect(page.getByText(/Imported 1 vault/)).toBeVisible()
  await upload.setInputFiles(path)
  await expect(page.getByText(/Vault conflict/)).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('link', { name: 'Outline' }).click()
  await expect(editor).toContainText('Original body')
})

test('document graph navigates connected and isolated notes', async ({ page }) => {
  test.setTimeout(60000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await createDoc(page, 'Unlinked')
  await createDoc(page, 'Target')
  const editor = await createDoc(page, 'Source')
  await editor.click()
  await page.keyboard.insertText('[[Target]]')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  const graph = page.getByRole('dialog', { name: 'Document graph' })
  await expect(graph.getByText(/3 docs · 1 link/)).toBeVisible()
  await expect(graph.getByRole('link', { name: 'Unlinked' })).toBeVisible()
  await graph.getByRole('link', { name: 'Target' }).click()
  await expect(page.getByRole('heading', { name: 'Target', exact: true })).toBeVisible()
})

test('a save conflict offers both versions instead of dropping the draft', async ({ page }) => {
  test.setTimeout(60000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Shared')
  const other = await page.context().newPage()
  await other.goto(page.url())
  const second = other.getByRole('textbox', { name: 'Document Markdown' })
  await expect(second).toBeVisible()
  // Hold back live updates and saves of the first tab while the second one saves.
  async function collide(theirs: string, mine: string) {
    await page.route('**/_serverFn/**', (route) => route.abort())
    await editor.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(mine)
    await expect(page.getByText('Not saved', { exact: true })).toBeVisible()
    await second.click()
    await other.keyboard.press('Control+a')
    await other.keyboard.insertText(theirs)
    await expect(other.getByText('Saved', { exact: true })).toBeVisible()
    await page.unroute('**/_serverFn/**')
    await page.getByRole('main').getByRole('button', { name: 'Retry' }).click()
  }
  await collide('Their text', 'My text')
  await page.getByRole('button', { name: 'Overwrite with my version' }).click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(second).toContainText('My text')
  await collide('Newer text', 'Old text')
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Load latest version' }).click()
  await expect(editor).toContainText('Newer text')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a long document is rendered once its text proves harmless @build', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Long')
  await editor.click()
  await page.keyboard.insertText('# Chapter\n\n' + 'Some **bold** text. '.repeat(500))
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const article = page.getByRole('article', { name: 'Document preview' })
  await expect(article.getByRole('heading', { name: 'Chapter' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await editor.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(']'.repeat(60000))
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(article.locator('pre')).toContainText(']]]]')
  await page.waitForTimeout(4000)
  await page.getByRole('button', { name: 'Edit', exact: true }).click({ timeout: 2000 })
  await expect(editor).toBeVisible()
})

test('Escape and an accidental close keep an unsaved sketch', async ({ page }) => {
  test.setTimeout(60000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'New sketch' }).click()
  await page.getByLabel('Sketch name').fill('Draft')
  await expect(page.getByRole('button', { name: 'Save sketch' })).toBeEnabled({ timeout: 30000 })
  await page.locator('.excalidraw canvas.interactive').click()
  await page.keyboard.press('r')
  await page.mouse.move(350, 310)
  await page.mouse.down()
  await page.mouse.move(520, 490, { steps: 10 })
  await page.mouse.up()
  await page.keyboard.press('Escape')
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
  await expect(cancel).toBeVisible()
  let question = ''
  page.once('dialog', (dialog) => {
    question = dialog.message()
    void dialog.dismiss()
  })
  await cancel.click()
  expect(question).toContain('Discard')
  await expect(cancel).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await cancel.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('switching project in Docs opens the new file list and drops the previous selection', async ({
  page,
}) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await createDoc(page, 'Website notes')
  await createProject(page, 'App', 'APP')
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await createDoc(page, 'App notes')
  await page.getByRole('link', { name: 'Docs of Website' }).click()
  await expect(page.getByRole('heading', { name: 'Project files' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Website notes' })).toBeVisible()
  await expect(page.getByText('App notes')).toHaveCount(0)
})

test('sign out waits for the current document and keeps a failed draft open', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Draft')
  await page.route('**/_serverFn/**', (route) => route.abort())
  await editor.click()
  await page.keyboard.insertText('Keep this edit')
  await page.getByRole('button', { name: /Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByText('Not saved', { exact: true })).toBeVisible()
  await expect(editor).toContainText('Keep this edit')
  await page.unroute('**/_serverFn/**')
  await page.getByRole('button', { name: /Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

// A small image in one color, so tests can tell uploads apart.
async function picture(page: Page, color: string) {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 320
    const context = canvas.getContext('2d')!
    context.fillStyle = fill
    context.fillRect(0, 0, 640, 320)
    return canvas.toDataURL('image/png').split(',')[1]
  }, color)
  return { name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
}
async function transfer(
  target: ReturnType<Page['getByRole']>,
  type: 'paste' | 'drop',
  file: Awaited<ReturnType<typeof picture>>,
  // Distance from the top of the element.
  top = 5,
) {
  await target.evaluate(
    (element, { type, base64, name, top }) => {
      const data = new DataTransfer()
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      data.items.add(new File([bytes], name, { type: 'image/png' }))
      const options = { bubbles: true, cancelable: true }
      const { x, y } = element.getBoundingClientRect()
      element.dispatchEvent(
        type === 'paste'
          ? new ClipboardEvent(type, { ...options, clipboardData: data })
          : new DragEvent(type, {
              ...options,
              dataTransfer: data,
              clientX: x + 5,
              clientY: y + top,
            }),
      )
    },
    { type, base64: file.buffer.toString('base64'), name: file.name, top },
  )
}
const loaded = (image: ReturnType<Page['locator']>) =>
  expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(640)

test('images are pasted, dropped and chosen in a doc and move with the vault', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Gallery')
  await editor.click()
  await page.keyboard.type('Start ')
  await transfer(editor, 'paste', await picture(page, '#f00'))
  await expect(editor).toContainText('Start ![[image.png]]')
  // The cursor continues behind the image.
  await page.keyboard.type(' end')
  await expect(editor).toContainText('![[image.png]] end')
  await transfer(editor, 'drop', await picture(page, '#0f0'))
  await expect(editor).toContainText('![[image-2.png]]Start')
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.getByLabel('Choose images').setInputFiles(await picture(page, '#00f'))
  await expect(editor).toContainText('![[image-3.png]]')
  await page.getByLabel('Choose images').setInputFiles({
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg/>'),
  })
  await expect(page.getByRole('alert')).toContainText('Choose a PNG')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(
    ' ![[image.png|120]] ![[gone.png]] ![x](https://example.org/a.png)',
  )
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Preview' }).click()
  const preview = page.getByRole('article', { name: 'Document preview' })
  const images = preview.locator('img')
  await expect(images).toHaveCount(4)
  for (let i = 0; i < 4; i++) await loaded(images.nth(i))
  expect((await images.nth(3).boundingBox())!.width).toBeCloseTo(120, 0)
  await expect(preview).toContainText('Missing image · gone.png')

  await page.getByRole('button', { name: 'Vault' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export ZIP' }).click()
  const path = await (await download).path()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await createProject(page, 'Second', 'SEC')
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'Vault' }).click()
  await page.getByLabel('Import ZIP').setInputFiles(path)
  await expect(page.getByText('Imported 4 vault entries.')).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('link', { name: 'Gallery' }).click()
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(images).toHaveCount(4)
  await loaded(images.first())
})

test('images work in issue descriptions and comments', async ({ page }) => {
  await startProject(page)
  await add(page, 'Broken header')
  await page.getByText('Broken header', { exact: true }).click()
  await details(page).getByRole('button', { name: 'Add a description…' }).click()
  const description = details(page).getByRole('textbox', { name: 'Description' })
  await description.fill('Before after')
  await description.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(7, 7))
  await transfer(description, 'paste', await picture(page, '#f00'))
  await expect(description).toHaveValue('Before ![[image.png]]after')
  await details(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(description).toHaveCount(0)
  await loaded(details(page).locator('.markdown img'))
  await details(page)
    .getByLabel('Choose images')
    .setInputFiles(await picture(page, '#00f'))
  await expect(details(page).getByLabel('Comment', { exact: true })).toHaveValue('![[image-2.png]]')
  await details(page).getByRole('button', { name: 'Post comment' }).click()
  await expect(details(page).locator('.markdown img')).toHaveCount(2)
  await loaded(details(page).locator('.markdown img').nth(1))
})

// Holds back image uploads until the returned function runs.
async function holdUploads(page: Page) {
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().headers()['content-type']?.startsWith('multipart/')) await released
    await route.continue()
  })
  return release
}

test('images keep their place while a doc changes and before it closes', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Gallery')
  await editor.click()
  await page.keyboard.insertText('First line\nold')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const other = await page.context().newPage()
  await other.goto(page.url())
  const otherEditor = other.getByRole('textbox', { name: 'Document Markdown' })
  await expect(otherEditor).toContainText('First line')

  // Two uploads run while someone else changes the text above them.
  let release = await holdUploads(page)
  await page.keyboard.press('Shift+Home')
  await transfer(editor, 'paste', await picture(page, '#f00'))
  await transfer(editor, 'paste', await picture(page, '#0f0'))
  await expect(page.getByText('Uploading image…')).toBeVisible()
  await otherEditor.click()
  await other.keyboard.press('ControlOrMeta+Home')
  await other.keyboard.insertText('Remote ')
  await expect(editor).toContainText('Remote First line')
  release()
  const lines = editor.locator('.cm-line')
  await expect(lines).toHaveText(['Remote First line', '![[image.png]]![[image-2.png]]'])
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.unroute('**/_serverFn/**')

  // Text that is selected later stays. Dropping below the text adds the image at its end.
  release = await holdUploads(page)
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(' end')
  await transfer(editor, 'paste', await picture(page, '#ff0'))
  await expect(page.getByText('Uploading image…')).toBeVisible()
  await page.keyboard.press('Shift+Home')
  release()
  await expect(lines.last()).toHaveText('![[image.png]]![[image-2.png]] end![[image-3.png]]')
  await page.keyboard.press('ControlOrMeta+Home')
  expect((await editor.boundingBox())!.height).toBeGreaterThan(500)
  await transfer(editor, 'drop', await picture(page, '#0ff'), 400)
  await expect(lines.last()).toHaveText(/end!\[\[image-3\.png\]\]!\[\[image-4\.png\]\]$/)
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.unroute('**/_serverFn/**')

  // Leaving waits for the upload.
  release = await holdUploads(page)
  await page.keyboard.press('ControlOrMeta+End')
  await transfer(editor, 'paste', await picture(page, '#00f'))
  await expect(page.getByText('Uploading image…')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Website', exact: true }).click()
  await page.waitForTimeout(300)
  await expect(editor).toBeVisible()
  release()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
  await expect(otherEditor).toContainText('![[image-5.png]]')
})

test('a comment survives a failed request and images can be undone', async ({ page }) => {
  await startProject(page)
  await add(page, 'Broken header')
  await page.getByText('Broken header', { exact: true }).click()
  const comment = details(page).getByLabel('Comment', { exact: true })
  await comment.click()
  await page.keyboard.type('See this')
  await comment.press('Shift+Home')
  await transfer(comment, 'paste', await picture(page, '#f00'))
  await expect(comment).toHaveValue('![[image.png]]')
  await comment.press('ControlOrMeta+z')
  await expect(comment).toHaveValue('See this')
  await comment.press('ControlOrMeta+z')
  await expect(comment).toHaveValue('')

  // Images added in a row keep their order.
  await transfer(comment, 'paste', await picture(page, '#0f0'))
  await transfer(comment, 'paste', await picture(page, '#00f'))
  await expect(comment).toHaveValue('![[image-2.png]]![[image-3.png]]')

  // Each image goes to where it was added, and the text field does not take the focus back.
  await comment.fill('keep')
  const release = await holdUploads(page)
  await transfer(comment, 'paste', await picture(page, '#ff0'))
  await page.keyboard.type(' mid ')
  await transfer(comment, 'paste', await picture(page, '#0ff'))
  await page.keyboard.type(' tail')
  await comment.press('Shift+Home')
  await comment.blur()
  release()
  await expect(comment).toHaveValue('keep![[image-4.png]] mid ![[image-5.png]] tail')
  await expect(comment).not.toBeFocused()
  await page.unroute('**/_serverFn/**')
  await comment.fill('![[image-2.png]]![[image-3.png]]')

  await page.route('**/_serverFn/**', (route) => route.abort())
  await details(page).getByRole('button', { name: 'Post comment' }).click()
  await expect(details(page).getByRole('alert')).toContainText('Could not post your comment')
  await expect(comment).toHaveValue('![[image-2.png]]![[image-3.png]]')
  await page.unroute('**/_serverFn/**')
  await details(page).getByRole('button', { name: 'Post comment' }).click()
  await expect(details(page).locator('.markdown img')).toHaveCount(2)
  await expect(comment).toHaveValue('')
})

test('wide pages show the editor next to a preview that follows it', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 700 })
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  const editor = await createDoc(page, 'Manual')
  const preview = page.getByRole('article', { name: 'Document preview' })
  const mode = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(mode('Split')).toHaveAttribute('aria-pressed', 'true')
  await editor.click()
  const chapter = (n: number) => '# Chapter ' + n + '\n' + 'Text\n\n'.repeat(12)
  await page.keyboard.insertText([1, 2, 3, 4].map(chapter).join(''))
  await expect(preview.getByRole('heading', { name: 'Chapter 4' })).toBeAttached()
  await page.getByRole('navigation', { name: 'Outline' }).getByText('Chapter 3').click()
  await editor.getByText('# Chapter 3').evaluate((line) => line.scrollIntoView())
  await expect(preview.getByRole('heading', { name: 'Chapter 3' })).toBeInViewport()
  await expect(preview.getByRole('heading', { name: 'Chapter 1' })).not.toBeInViewport()

  // Without enough room, only the editor stays.
  await page.setViewportSize({ width: 1200, height: 700 })
  await expect(preview).toHaveCount(0)
  await expect(mode('Split')).toHaveCount(0)
  await expect(mode('Edit')).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 1700, height: 700 })
  await expect(preview).toBeVisible()
  await mode('Edit').click()
  await expect(preview).toHaveCount(0)
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(mode('Edit')).toHaveAttribute('aria-pressed', 'true')
  await expect(mode('Split')).toBeVisible()
  await expect(preview).toHaveCount(0)
})
