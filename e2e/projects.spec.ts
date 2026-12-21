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
test('dragging a card updates a second board without reload and persists its status', async ({
  page,
}) => {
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
  const second = await page.context().newPage()
  const connected = second.waitForResponse((r) => r.url().includes('/api/events?'))
  await second.goto(page.url())
  expect((await connected).headers()['content-type']).toContain('text/event-stream')
  await expect(second.getByRole('region', { name: 'Todo' }).getByText('WEB-1')).toBeVisible()
  let navigated = false
  second.on('framenavigated', () => {
    navigated = true
  })
  const start = (await todo.getByRole('button', { name: /WEB-1/ }).boundingBox())!
  const end = (await review.boundingBox())!
  await page.mouse.move(start.x + 25, start.y + 25)
  await page.mouse.down()
  await page.mouse.move(end.x + 60, end.y + 100, { steps: 24 })
  await page.mouse.up()
  await expect(review.getByText('WEB-1')).toBeVisible()
  await expect(second.getByRole('region', { name: 'Review' }).getByText('WEB-1')).toBeVisible()
  await expect(second.getByRole('region', { name: 'Todo' }).getByText('WEB-1')).toHaveCount(0)
  expect(navigated).toBe(false)
  await second.close()
  await page.reload()
  await expect(review.getByText('WEB-1')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: /Switch project or workspace, Website/ }).click()
  await page.getByRole('menuitem', { name: 'New project' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create project' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Project name').fill('App')
  await dialog.getByLabel('Project key').fill('APP')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('button', { name: /Switch project or workspace, App/ }).click()
  await page.getByRole('menuitem', { name: 'Website' }).click()
  await expect(
    page.getByRole('button', { name: /Switch project or workspace, Website/ }),
  ).toBeVisible()
})

test('the issue list combines status, label, priority and assignee filters', async ({ page }) => {
  test.setTimeout(60_000)
  await createProject(page)
  await createIssue(page, 'Regular task')
  await page.getByRole('button', { name: 'New issue' }).click()
  await page.getByLabel('Issue title').fill('Review landing page')
  await page.getByRole('combobox', { name: 'Priority', exact: true }).selectOption('High')
  await page
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption({ label: 'In Progress' })
  await page
    .getByRole('combobox', { name: 'Assignee', exact: true })
    .selectOption({ label: 'Tester' })
  await page.getByRole('button', { name: 'New label' }).click()
  await page.getByLabel('Label name').fill('Design')
  await page.getByRole('button', { name: 'Create label' }).click()
  await expect(page.getByRole('checkbox', { name: 'Design' })).toBeChecked()
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByText('WEB-2')).toBeVisible()
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Issues', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Filter' }).click()
  for (const [field, value] of [
    ['Status', 'In Progress'],
    ['Priority', 'High'],
    ['Assignee', 'Tester'],
    ['Label', 'Design'],
  ]) {
    await page.getByRole('combobox', { name: field, exact: true }).selectOption({ label: value })
    await expect(page.getByText('WEB-2')).toBeVisible()
    await expect(page.getByText('WEB-1')).toHaveCount(0)
  }
  await page.getByRole('combobox', { name: 'Priority' }).selectOption('Low')
  await expect(page.getByText('No issues match these filters')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('WEB-1')).toBeVisible()
})

test('issue detail links, comments, edits and activity survive reloads', async ({ page }) => {
  test.setTimeout(60_000)
  await createProject(page)
  await createIssue(page, 'Check the links')
  await createIssue(page, 'Publish site')
  await page.getByRole('button', { name: /WEB-1/ }).click()
  await expect(page.getByRole('heading', { name: 'Check the links' })).toBeVisible()
  await expect(page.locator('article strong').filter({ hasText: 'Ready' })).toBeVisible()
  await page.getByRole('button', { name: 'Add relation' }).click()
  await page.getByRole('button', { name: 'Link issue' }).click()
  await expect(page.getByRole('link', { name: /WEB-2/ })).toBeVisible()
  await page.getByLabel('Comment', { exact: true }).fill('Looks **great**!')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await expect(page.locator('article strong').filter({ hasText: 'great' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit status' }).click()
  await page
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption({ label: 'Review' })
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('moved from Todo to Review')).toBeVisible()
  await page.reload()
  await expect(page.getByText('moved from Todo to Review')).toBeVisible()
  await expect(page.locator('article strong').filter({ hasText: 'great' })).toBeVisible()
  await page.getByRole('link', { name: /WEB-2/ }).click()
  await expect(page.getByText('Blocked by', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remove relation to WEB-1' }).click()
  await expect(page.getByText('Blocked by', { exact: true })).toHaveCount(0)
})

test('moving a todo carries its deadline and private reminder into the first Todo status', async ({
  page,
}) => {
  await createProject(page)
  await page.getByRole('link', { name: 'Todos', exact: true }).click()
  const box = page.getByRole('textbox', { name: 'New todo' })
  await box.fill('Publish site tomorrow at 9am')
  await box.press('Enter')
  await page.getByRole('button', { name: 'Publish site', exact: true }).click()
  await page.getByRole('button', { name: 'Add reminder' }).click()
  await page.getByRole('button', { name: 'Save todo' }).click()
  await page.getByRole('button', { name: 'Move Publish site to project' }).click()
  await page.getByRole('menuitem', { name: /Website/ }).click()
  await expect(page.getByText('No todos yet')).toBeVisible()
  await page.getByRole('link', { name: 'Board', exact: true }).click()
  await page.getByRole('region', { name: 'Todo' }).getByRole('button', { name: /WEB-1/ }).click()
  await expect(page.getByRole('button', { name: 'Edit due date' })).toContainText('09:00')
  await expect(page.getByRole('button', { name: 'Edit reminders' })).toContainText('1 · Only you')
})

test('mobile board switches status by tap and swipe and creates in the active column', async ({
  page,
}) => {
  await createProject(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const chips = page.getByRole('navigation', { name: 'Status' })
  await expect(chips.getByRole('button', { name: /In Progress/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await chips.getByRole('button', { name: /Todo/ }).click()
  await createIssue(page, 'Prepare release')
  const todo = page.getByRole('region', { name: 'Todo' })
  await expect(todo.getByRole('link', { name: /Prepare release/ })).toBeVisible()
  await todo.dispatchEvent('touchstart', {
    touches: [{ identifier: 1, clientX: 240, clientY: 302 }],
  })
  await todo.dispatchEvent('touchend', {
    changedTouches: [{ identifier: 1, clientX: 92, clientY: 300 }],
  })
  await expect(page.getByRole('heading', { name: 'In Progress' })).toBeVisible()
  await page.getByRole('button', { name: 'Issue in In Progress' }).click()
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Status' }).locator('option:checked'),
  ).toHaveText('In Progress')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})

test('C opens a new issue outside text inputs and Escape dismisses the active dialog', async ({
  page,
}) => {
  await createProject(page)
  await page.keyboard.press('c')
  const dialog = page.getByRole('dialog', { name: 'New issue' })
  await expect(dialog).toBeVisible()
  await page.getByLabel('Issue title').click()
  await page.keyboard.type('ccc')
  await expect(page.getByLabel('Issue title')).toHaveValue('ccc')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: 'Search pages' })
  await expect(palette).toBeVisible()
  await page.keyboard.type('c')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
})
test('empty assignment and board states give way to a real issue', async ({ page }) => {
  await createProject(page)
  await expect(page.getByText(/No issues yet/)).toBeVisible()
  await page.getByRole('link', { name: 'My issues' }).click()
  await expect(page.getByText('No issues assigned to you')).toBeVisible()
  await page.keyboard.press('c')
  await page.getByLabel('Issue title').fill('Review new assignment')
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Assignee' })
    .selectOption({ label: 'Tester' })
  await page.getByRole('button', { name: 'Create issue' }).click()
  await page.getByRole('button', { name: /Review new assignment/ }).click()
  await expect(page.getByRole('heading', { name: 'Review new assignment' })).toBeVisible()
})

test('a saved list view reopens from the board with its original filters', async ({ page }) => {
  test.setTimeout(60000)
  await createProject(page)
  await createIssue(page, 'Regular task')
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Issues', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Filter' }).click()
  await page.getByRole('combobox', { name: 'Priority' }).selectOption('High')
  await page.getByRole('button', { name: 'Save view' }).click()
  await page.getByLabel('View name').fill('Important')
  await page.getByRole('button', { name: 'Create view' }).click()
  await expect(page.getByRole('button', { name: /Filter · Important/ })).toBeVisible()
  await page.getByRole('link', { name: 'Board', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Filter' }).click()
  await page
    .getByRole('combobox', { name: 'Saved view' })
    .selectOption({ label: 'Important · List' })
  await expect(page.getByText('No issues match these filters')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Priority' })).toHaveValue('High')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('Regular task')).toBeVisible()
})
