import { test, expect, type Page } from '@playwright/test'
import { add, details, openIssueForm, openSchedule, property, startProject } from './helpers'
import { choose } from './select'

async function createIssue(page: Page, title: string) {
  await openIssueForm(page, title)
  await page.getByLabel('Description').fill('**Ready** to test.')
  await page.getByLabel('Story points').fill('3')
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(title, { exact: true })).toBeVisible()
}
test('dragging a card updates a second board without reload and persists its status', async ({
  page,
}) => {
  test.setTimeout(60000)
  await startProject(page)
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

test('the button at the end of a board column creates an issue in that status', async ({
  page,
}) => {
  await startProject(page)
  const inProgress = page.getByRole('region', { name: 'In Progress' })
  const done = page.getByRole('region', { name: 'Done' })
  await expect(done.getByRole('button', { name: 'New issue', exact: true })).toHaveCount(0)
  await inProgress.getByRole('button', { name: 'New issue', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New issue' })
  await expect(dialog.getByRole('combobox', { name: 'Status' })).toHaveText('In Progress')
  await dialog.getByLabel('Issue title').fill('Wire column button')
  await dialog.getByRole('button', { name: 'Create issue' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(inProgress.getByRole('button', { name: /Wire column button/ })).toBeVisible()
})

test('the issue list combines status, label, priority and assignee filters', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await createIssue(page, 'Regular task')
  await openIssueForm(page, 'Review landing page')
  await choose(page, page.getByRole('combobox', { name: 'Priority', exact: true }), 'High')
  await choose(page, page.getByRole('combobox', { name: 'Status', exact: true }), 'In Progress')
  await choose(page, page.getByRole('combobox', { name: 'Assignee', exact: true }), 'Tester')
  await page.getByRole('button', { name: 'New label' }).click()
  await page.getByLabel('Label name').fill('Design')
  await page.getByRole('button', { name: 'Create label' }).click()
  await expect(page.getByRole('checkbox', { name: 'Design' })).toBeChecked()
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByText('WEB-2')).toBeVisible()
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(page.getByRole('link', { name: /WEB-2/ })).toBeVisible()
  await page.getByRole('button', { name: 'Filter' }).click()
  for (const [field, value] of [
    ['Status', 'In Progress'],
    ['Priority', 'High'],
    ['Assignee', 'Tester'],
    ['Label', 'Design'],
  ]) {
    await choose(page, page.getByRole('combobox', { name: field, exact: true }), value)
    await expect(page.getByText('WEB-2')).toBeVisible()
    await expect(page.getByText('WEB-1')).toHaveCount(0)
  }
  await choose(page, page.getByRole('combobox', { name: 'Priority' }), 'Low')
  await expect(page.getByText('No issues match these filters')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('WEB-1')).toBeVisible()
})

test('issue detail links, comments, edits and activity survive reloads', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await createIssue(page, 'Check the links')
  await createIssue(page, 'Publish site')
  await page.getByRole('button', { name: /WEB-1/ }).click()
  await details(page).getByRole('link', { name: 'Open full page' }).click()
  await expect(page.getByRole('heading', { name: 'Check the links' })).toBeVisible()
  await expect(page.locator('article strong').filter({ hasText: 'Ready' })).toBeVisible()
  await page.getByRole('button', { name: 'Add relation' }).click()
  await page.getByRole('button', { name: 'Link issue' }).click()
  await expect(page.getByRole('link', { name: /WEB-2/ })).toBeVisible()
  await page.getByLabel('Comment', { exact: true }).fill('Looks **great**!')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await expect(page.locator('article strong').filter({ hasText: 'great' })).toBeVisible()
  await property(page, 'Status').click()
  await page.getByRole('menuitem', { name: 'Review' }).click()
  await expect(page.getByText('moved from Todo to Review')).toBeVisible()
  await page.reload()
  await expect(page.getByText('moved from Todo to Review')).toBeVisible()
  await expect(page.locator('article strong').filter({ hasText: 'great' })).toBeVisible()
  await page.getByRole('link', { name: /WEB-2/ }).click()
  await expect(page.getByText('Blocked by', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remove relation to WEB-1' }).click()
  await expect(page.getByText('Blocked by', { exact: true })).toHaveCount(0)
})

test('every field of an issue is edited in the side panel', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await add(page, 'Check the links')
  await page.getByRole('button', { name: /WEB-1/ }).click()
  await details(page).getByRole('button', { name: 'Add a description…' }).click()
  const description = details(page).getByRole('textbox', { name: 'Description' })
  await description.fill('Starts **here**')
  // A draft survives closing the panel.
  await details(page).getByRole('button', { name: 'Close details' }).click()
  await page.getByRole('button', { name: /WEB-1/ }).click()
  await expect(description).toHaveValue('Starts **here**')
  await description.press('Control+Enter')
  await expect(details(page).locator('strong').filter({ hasText: 'here' })).toBeVisible()
  await details(page).getByRole('button', { name: 'Edit description' }).click()
  await description.press('Escape')
  await expect(description).toHaveCount(0)
  await expect(details(page)).toBeVisible()

  await property(page, 'Effort').click()
  await page.getByRole('spinbutton', { name: 'Story points' }).fill('5')
  await page.keyboard.press('Enter')
  await expect(property(page, 'Effort')).toHaveText('5 points')

  await property(page, 'Labels').click()
  await page.getByRole('button', { name: 'New label' }).click()
  await page.getByLabel('Label name').fill('Design')
  await page.getByRole('button', { name: 'Create label' }).click()
  await expect(page.getByRole('checkbox', { name: 'Design' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(property(page, 'Labels')).toHaveText('Design')
  await expect(property(page, 'Labels')).toBeFocused()
  await page.keyboard.press('z')
  await expect(property(page, 'Labels')).toHaveText('None')

  // The menu for the due date leads to the popover with time and reminders.
  await property(page, 'Due date').click()
  await page.getByRole('menuitem', { name: 'Date, time and reminders…' }).click()
  const editor = page.getByRole('dialog', { name: 'Due date and reminders' })
  await editor.getByLabel('Due date', { exact: true }).fill('2099-04-04')
  await editor.getByLabel('Time (optional)', { exact: true }).fill('09:00')
  await editor.getByRole('button', { name: 'Add reminder' }).click()
  await editor.getByLabel('Reminder value').fill('120')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(property(page, 'Due date')).toContainText('Apr 4, 09:00')
  await expect(property(page, 'Reminders')).toContainText('2 hours before')
  // Removing the date takes the relative reminder with it. Undo brings both back.
  await property(page, 'Due date').click()
  await page.getByRole('menuitem', { name: 'No date' }).click()
  await expect(property(page, 'Reminders')).toHaveText('None')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(property(page, 'Reminders')).toContainText('2 hours before')
  await page.reload()
  await expect(property(page, 'Effort')).toHaveText('5 points')
})

test('moving a todo carries its deadline and private reminder into the first Todo status', async ({
  page,
}) => {
  await startProject(page)
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await add(page, 'Publish site tomorrow at 9am')
  await openSchedule(page, 'Publish site')
  await page.getByRole('button', { name: 'Add reminder' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await details(page).getByRole('button', { name: 'Move to project' }).click()
  await page.getByRole('menuitem', { name: /Website/ }).click()
  await expect(details(page).getByText('WEB-1')).toBeVisible()
  await expect(details(page).getByRole('button', { name: /Due date/ })).toContainText('09:00')
  await expect(details(page).getByRole('button', { name: /Reminders/ })).toContainText('Only you')
  await page.getByRole('link', { name: 'Website', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'Todo' }).getByRole('button', { name: /WEB-1/ }),
  ).toBeVisible()
})

test('mobile board switches status by tap and swipe and creates in the active column', async ({
  page,
}) => {
  await startProject(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const chips = page.getByRole('navigation', { name: 'Status' })
  await expect(chips.getByRole('button', { name: /In Progress/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await chips.getByRole('button', { name: /Todo/ }).click()
  await page.getByRole('button', { name: 'Issue in Todo' }).click()
  await page.getByLabel('Issue title').fill('Prepare release')
  await page.getByRole('button', { name: 'Create issue' }).click()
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
  await expect(page.getByRole('dialog').getByRole('combobox', { name: 'Status' })).toHaveText(
    'In Progress',
  )
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await chips.getByRole('button', { name: /Todo/ }).click()
  await todo.getByRole('link', { name: /Prepare release/ }).click()
  await expect(details(page)).toBeVisible()
  await details(page).getByRole('button', { name: 'Close details' }).click()
  await expect(todo.getByRole('link', { name: /Prepare release/ })).toBeVisible()
})

test('C opens the quick entry outside text inputs and Escape dismisses the active dialog', async ({
  page,
}) => {
  await startProject(page)
  await page.keyboard.press('c')
  const dialog = page.getByRole('dialog', { name: 'New issue or todo' })
  await expect(dialog).toBeVisible()
  await page.keyboard.type('ccc')
  await expect(dialog.getByRole('textbox')).toHaveValue('ccc')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: 'Search and commands' })
  await expect(palette).toBeVisible()
  await page.keyboard.type('c')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
})
test('empty assignment and board states give way to a real issue', async ({ page }) => {
  await startProject(page)
  await expect(page.getByText(/No issues yet/)).toBeVisible()
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await expect(page.getByText(/Nothing to do right now/)).toBeVisible()
  await add(page, 'Review new assignment #web @me')
  await page.getByRole('link', { name: 'WEB-1 Review new assignment' }).click()
  await expect(details(page).getByRole('textbox', { name: 'Title' })).toHaveValue(
    'Review new assignment',
  )
})

test('a saved list view reopens from the board with its original filters', async ({ page }) => {
  test.setTimeout(60000)
  await startProject(page)
  await createIssue(page, 'Regular task')
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(page.getByRole('link', { name: /WEB-1/ })).toBeVisible()
  await page.getByRole('button', { name: 'Filter' }).click()
  await choose(page, page.getByRole('combobox', { name: 'Priority' }), 'High')
  await page.getByRole('button', { name: 'Save view' }).click()
  await page.getByLabel('View name').fill('Important')
  await page.getByRole('button', { name: 'Create view' }).click()
  const views = page.getByRole('navigation', { name: 'Views' })
  const important = views.getByRole('link', { name: 'Important' })
  await expect(important).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Pin to sidebar' }).click()
  const pin = page.getByRole('navigation', { name: 'Pinned' }).getByRole('link')
  await expect(pin).toHaveText('Important')
  await page.getByRole('link', { name: 'Website', exact: true }).click()
  await page.getByRole('link', { name: 'Board', exact: true }).click()
  await expect(page.getByText('Regular task')).toBeVisible()
  await pin.click()
  await expect(page).toHaveURL(/\/issues/)
  await expect(page.getByText('No issues match these filters')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Filter · 1' }).click()
  await expect(page.getByRole('combobox', { name: 'Priority' })).toHaveText('High')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('Regular task')).toBeVisible()
  await page.getByRole('button', { name: 'Unpin from sidebar' }).click()
  await expect(pin).toHaveCount(0)
})

test('task checkboxes in issue descriptions toggle directly and persist across reloads', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await startProject(page)
  await openIssueForm(page, 'Release checklist')
  await page
    .getByLabel('Description')
    .fill(
      '```md\n- [ ] ignore fenced\n```\n\n- [ ] Write release notes\n  - [x] Verify staging\n- [ ] Publish package',
    )
  await page.getByRole('button', { name: 'Create issue' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: /WEB-1/ }).click()
  const panelChecks = details(page).locator('.markdown input[type="checkbox"]')
  await expect(panelChecks).toHaveCount(3)
  await expect(panelChecks.nth(0)).not.toBeChecked()
  await expect(panelChecks.nth(1)).toBeChecked()
  await expect(panelChecks.nth(2)).not.toBeChecked()

  // Toggle two checkboxes rapidly in the side panel without entering edit mode.
  await panelChecks.nth(0).click()
  await panelChecks.nth(2).click()
  await expect(panelChecks.nth(0)).toBeChecked()
  await expect(panelChecks.nth(1)).toBeChecked()
  await expect(panelChecks.nth(2)).toBeChecked()

  // Open the full issue detail page, verify persistence, and uncheck the nested item.
  await details(page).getByRole('link', { name: 'Open full page' }).click()
  const pageChecks = page.locator('article .markdown input[type="checkbox"]')
  await expect(pageChecks).toHaveCount(3)
  await expect(pageChecks.nth(0)).toBeChecked()
  await expect(pageChecks.nth(1)).toBeChecked()
  await expect(pageChecks.nth(2)).toBeChecked()

  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.ok())
  await pageChecks.nth(1).click()
  await expect(pageChecks.nth(1)).not.toBeChecked()
  await saved

  // Reload and verify the toggled state and untouched Markdown persisted.
  await page.reload()
  await expect(pageChecks).toHaveCount(3)
  await expect(pageChecks.nth(0)).toBeChecked()
  await expect(pageChecks.nth(1)).not.toBeChecked()
  await expect(pageChecks.nth(2)).toBeChecked()

  await page.getByRole('button', { name: 'Edit description' }).click()
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue(
    '```md\n- [ ] ignore fenced\n```\n\n- [x] Write release notes\n  - [ ] Verify staging\n- [x] Publish package',
  )
})

test('descriptions and comments suggest people, issues and docs while typing', async ({ page }) => {
  test.setTimeout(60_000)
  await startProject(page)
  await createIssue(page, 'Check the links')
  const list = page.getByRole('listbox', { name: 'Suggestions' })
  const option = (name: RegExp) => list.getByRole('option', { name })

  // The board does not load the targets, and the list opens inside a dialog.
  await openIssueForm(page, 'Publish site')
  const dialog = page.getByRole('dialog', { name: 'New issue' })
  const description = dialog.getByLabel('Description')
  await description.click()
  await page.keyboard.type('After #che')
  await expect(option(/WEB-1.*Check the links/)).toHaveAttribute('aria-selected', 'true')
  // It opens at the text, not at the edge of the field.
  const [popup, field] = [(await list.boundingBox())!, (await description.boundingBox())!]
  expect(popup.x - field.x).toBeGreaterThan(30)
  expect(popup.x - field.x).toBeLessThan(90)
  expect(popup.y - field.y).toBeGreaterThan(15)
  expect(popup.y - field.y).toBeLessThan(60)
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.keyboard.type('c')
  await option(/WEB-1/).click()
  await expect(description).toHaveValue('After [[WEB-1]]')
  await expect(description).toBeFocused()
  await dialog.getByRole('button', { name: 'Create issue' }).click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: /WEB-2/ }).click()
  const comment = details(page).getByLabel('Comment', { exact: true })
  await comment.click()
  await page.keyboard.type('Hi @te')
  await expect(option(/Tester/)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(comment).toHaveValue('Hi @Tester ')
  await expect(list).toHaveCount(0)
  await page.keyboard.type('see [[web')
  await expect(list.getByRole('option')).toHaveCount(2)
  await page.keyboard.press('ArrowDown')
  await expect(option(/WEB-2/)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(comment).toHaveValue('Hi @Tester see [[WEB-2]]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(comment).toHaveValue('Hi @Tester see [[web')
  // The shortcut for sending wins over the list.
  await page.keyboard.press('End')
  await page.keyboard.type('-1')
  await expect(option(/WEB-1/)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(details(page).getByText('Hi @Tester see [[web-1')).toBeVisible()
})
