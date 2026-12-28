import { expect, test } from '@playwright/test'
import { add, createProject, details, startProject } from './helpers'
import { register } from './passkey'

test('one line creates issues and todos that share the same list', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await page.keyboard.press('c')
  const entry = page.getByRole('textbox', { name: 'New issue or todo' })
  await entry.fill('Fix login today #we')
  await entry.press('Tab')
  await expect(entry).toHaveValue('Fix login today #website ')
  await entry.pressSequentially('@me !urgent')
  await expect(page.getByRole('dialog')).toContainText('Issue in Website')
  await expect(page.getByRole('dialog')).toContainText('Urgent')
  await entry.press('Shift+Enter')
  await expect(entry).toHaveValue('')
  await entry.fill('Call the bank 2020-01-02')
  await entry.press('Enter')
  await expect(page.getByRole('heading', { name: 'Overdue 1' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Today 1' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'WEB-1 Fix login' })).toBeVisible()
  await expect(page.getByRole('definition')).toHaveText(['2', '1', '1', '0'])
  await expect(page.getByRole('link', { name: 'My work' })).toHaveAccessibleDescription('2 due')
  const aligned = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('main dl dt')].map((dt) => {
      const node = [...dt.childNodes].find(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      )
      const range = document.createRange()
      range.selectNodeContents(node!)
      const text = range.getBoundingClientRect()
      const dot = dt.querySelector('span')?.getBoundingClientRect()
      return {
        bottom: text.bottom,
        mid: (text.top + text.bottom) / 2,
        dotMid: dot ? (dot.top + dot.bottom) / 2 : null,
      }
    })
    return labels.every(
      (l) =>
        Math.abs(l.bottom - labels[0].bottom) < 1 &&
        (l.dotMid === null || Math.abs(l.dotMid - l.mid) < 1),
    )
  })
  expect(aligned).toBe(true)
})

test('keyboard changes an item, undoes it and keeps the list in place', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await add(page, 'First #web @me')
  await add(page, 'Second #web @me')
  const first = page.getByRole('link', { name: 'WEB-1 First' })
  const second = page.getByRole('link', { name: 'WEB-2 Second' })
  await expect(second).toBeVisible()
  await first.focus()
  await page.keyboard.press('p')
  await page.getByRole('menuitem', { name: 'High' }).click()
  await expect(page.getByText('Priority set to High')).toBeVisible()
  await expect(first).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(details(page).getByRole('button', { name: 'Priority: High' })).toBeVisible()
  await page.keyboard.press('z')
  await expect(details(page).getByRole('button', { name: 'Priority: None' })).toBeVisible()
  // The panel follows the selection.
  const rows = await page.locator('main [data-item]').allTextContents()
  await page.keyboard.press(rows[0] === 'First' ? 'j' : 'k')
  await expect(details(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Second')
  await page.keyboard.press('Escape')
  await expect(details(page)).toHaveCount(0)
  await second.focus()
  await page.keyboard.press('x')
  await expect(second).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(second).toBeVisible()
})

test('the palette acts on the selected item and a title can be edited in place', async ({
  page,
}) => {
  await startProject(page)
  await add(page, 'Plan launch')
  const card = page.getByRole('region', { name: 'Todo' }).getByRole('button', { name: /WEB-1/ })
  await card.click()
  await expect(page).toHaveURL(/\/board.*peek=/)
  const title = details(page).getByRole('textbox', { name: 'Title' })
  await title.fill('Plan the launch')
  await title.press('Enter')
  await expect(card).toContainText('Plan the launch')
  await card.focus()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('status')
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'In Progress' }).click()
  await expect(
    page.getByRole('region', { name: 'In Progress' }).getByRole('button', { name: /WEB-1/ }),
  ).toBeVisible()
})

test('pinned docs stay reachable from another project', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'Docs', exact: true }).click()
  await page.getByRole('button', { name: 'New doc', exact: true }).click()
  await page.getByLabel('Doc title').fill('Runbook')
  await page.getByRole('button', { name: 'Create doc', exact: true }).click()
  await page.getByRole('button', { name: 'Pin to sidebar' }).click()
  const pin = page
    .getByRole('navigation', { name: 'Pinned' })
    .getByRole('link', { name: 'Runbook' })
  await expect(pin).toHaveAttribute('aria-current', 'page')
  await createProject(page, 'App', 'APP')
  await page.keyboard.press('g')
  await page.keyboard.press('1')
  await expect(page.getByRole('heading', { name: 'Website', exact: true })).toBeVisible()
  await pin.click()
  await expect(page.getByRole('heading', { name: 'Runbook', exact: true })).toBeVisible()
})

test('C works right after the page has loaded', async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
  // Slow machines never press a key this early, so the time of the event is set here.
  await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true })
    Object.defineProperty(event, 'timeStamp', { value: 500 })
    document.body.dispatchEvent(event)
  })
  await expect(page.getByRole('textbox', { name: 'New issue or todo' })).toBeFocused()
})

test('changing, closing and searching keep the place in the list', async ({ page }) => {
  await startProject(page)
  for (const title of ['One', 'Two', 'Three']) await add(page, title)
  await page.getByRole('link', { name: 'List', exact: true }).click()
  const row = (name: string) => page.getByRole('link', { name, exact: true })
  await row('WEB-1 One').focus()
  await page.keyboard.press('s')
  await page.getByRole('menuitem', { name: 'Review' }).click()
  await expect(page.getByRole('heading', { name: 'Review 1' })).toBeVisible()
  await expect(row('WEB-1 One')).toBeFocused()
  // The row moved to another group, but the next one is still the one that followed it.
  await page.keyboard.press('j')
  await expect(row('WEB-2 Two')).toBeFocused()
  await page.keyboard.press('l')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Priority of WEB-3' }).click()
  await page.getByRole('menuitem', { name: 'High' }).click()
  await expect(page.getByText('Priority set to High')).toBeVisible()

  await row('WEB-2 Two').click()
  const title = details(page).getByRole('textbox', { name: 'Title' })
  await expect(title).toHaveValue('Two')
  await details(page).getByRole('button', { name: 'Next', exact: true }).click()
  await expect(title).toHaveValue('Three')
  // An unsent comment survives a detour over the full page.
  await expect(details(page).getByLabel('Comment', { exact: true })).toBeVisible()
  await page.keyboard.press('r')
  await page.keyboard.type('Half a thought')
  await details(page).getByRole('link', { name: 'Open full page' }).click()
  await expect(page.getByRole('complementary', { name: 'Issue properties' })).toBeVisible()
  const comment = page.getByLabel('Comment', { exact: true })
  await expect(comment).toHaveValue('Half a thought')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await expect(comment).toHaveValue('')

  // The list stays a list on the way back to a project.
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('1')
  await expect(page).toHaveURL(/\/issues\?project=/)

  // Enter before the results arrive must not offer to create what was searched for.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('web-2')
  await page.keyboard.press('Enter')
  await expect(title).toHaveValue('Two')
  await expect(page.getByRole('textbox', { name: 'New issue or todo' })).toHaveCount(0)
})

test('long titles stay inside the page on a phone', async ({ page }) => {
  await startProject(page)
  await add(page, 'A title that is much longer than the width of a small phone screen @me today')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const link of ['List', 'My work']) {
    await page.getByRole('link', { name: link, exact: true }).click()
    await expect(page.getByRole('link', { name: /WEB-1 A title/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  }
})

test('undo, search and a slow comment stay with the right issue', async ({ page }) => {
  await startProject(page)
  for (const title of ['One', 'Two', 'Three']) await add(page, title)
  const todo = page.getByRole('region', { name: 'Todo' })
  const cards = todo.locator('[data-item]')
  const card = (name: string) => page.getByRole('button', { name, exact: true })
  // A menu that is still fading out does not swallow the next shortcut.
  const slow = await page.addStyleTag({
    content: '[role="menu"][data-closed] { opacity: 0; transition: opacity 20s !important }',
  })
  await card('WEB-2 Two').focus()
  await page.keyboard.press('s')
  await page.getByRole('menuitem', { name: 'Review' }).click()
  await expect(cards).toHaveCount(2)
  await page.keyboard.press('z')
  await expect(cards).toContainText(['One', 'Two', 'Three'])
  await expect(page.locator('[role="menu"][data-closed]')).toHaveCount(1)
  await slow.evaluate((style: Element) => style.remove())

  // The shortcut changes the issue that the search opened, not the one that had the focus.
  await card('WEB-1 One').focus()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('web-3')
  await page.keyboard.press('Enter')
  const title = details(page).getByRole('textbox', { name: 'Title' })
  await expect(title).toHaveValue('Three')
  await page.keyboard.press('p')
  await expect(page.getByRole('menu')).toContainText('WEB-3')
  await page.keyboard.press('Escape')

  // The full page opens while the comment is still on its way.
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().postData()?.includes('On its way')) await released
    await route.continue()
  })
  const comment = page.getByLabel('Comment', { exact: true })
  await comment.fill('On its way')
  await page.getByRole('button', { name: 'Post comment' }).click()
  await details(page).getByRole('link', { name: 'Open full page' }).click()
  await expect(page.getByRole('complementary', { name: 'Issue properties' })).toBeVisible()
  await expect(comment).toHaveValue('On its way')
  await expect(comment).toBeDisabled()
  release()
  await expect(comment).toHaveValue('')
  await expect(comment).toBeEnabled()

  // The full page is not a list, so the project still opens as a board.
  await page.keyboard.press('g')
  await page.keyboard.press('1')
  await expect(page).toHaveURL(/\/board\?project=/)
})

test('several items change together and undo as one step', async ({ page }) => {
  await startProject(page)
  for (const title of ['One', 'Two', 'Three', 'Four']) await add(page, title)
  await page.getByRole('link', { name: 'List', exact: true }).click()
  const row = (name: string) => page.getByRole('link', { name, exact: true })
  const bar = page.getByRole('toolbar', { name: 'Selected items' })
  await row('WEB-2 Two').focus()
  await page.keyboard.press('v')
  await page.keyboard.press('Shift+J')
  await expect(bar).toContainText('2 selected')
  await bar.getByRole('button', { name: 'Status' }).click()
  await page.getByRole('menuitem', { name: 'Review' }).click()
  await expect(page.getByText('Moved to Review · 2 items')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Review 2' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('main [data-item]')).toContainText(['One', 'Two', 'Three', 'Four'])
  await expect(page.getByRole('heading', { name: 'Todo 4' })).toBeVisible()

  // A click selects now. The shortcut for one item changes all of them.
  await row('WEB-3 Three').click()
  await row('WEB-4 Four').click()
  await expect(details(page)).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Select WEB-3 Three' })).not.toBeChecked()
  await page.keyboard.press('p')
  await page.getByRole('menuitem', { name: 'High' }).click()
  await expect(page.getByText('Priority set to High · 2 items')).toBeVisible()

  // Rows that a filter hides are not changed.
  await page.getByRole('button', { name: 'Filter' }).click()
  await page.getByRole('combobox', { name: 'Priority' }).click()
  await page.getByRole('option', { name: 'None' }).click()
  await expect(row('WEB-2 Two')).toHaveCount(0)
  await expect(page.locator('main [data-item]')).toHaveCount(2)
  await page.getByRole('checkbox', { name: 'Select all in Todo' }).click()
  await expect(bar).toContainText('2 selected')
  await bar.getByRole('button', { name: 'Mark as done' }).click()
  await expect(page.getByText('Completed · 2 items')).toBeVisible()
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByRole('heading', { name: 'Todo 2' })).toBeVisible()
  await expect(row('WEB-2 Two')).toBeVisible()
  await expect(row('WEB-4 Four')).toBeVisible()
})

test('todos move to a project together', async ({ page }) => {
  await startProject(page)
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await add(page, 'Water plants')
  await add(page, 'Call bank')
  await page.getByRole('button', { name: 'Select items in No date' }).click()
  await page.getByRole('checkbox', { name: 'Select all in No date' }).click()
  const bar = page.getByRole('toolbar', { name: 'Selected items' })
  await expect(bar.getByRole('button', { name: 'Status' })).toHaveCount(0)
  await bar.getByRole('button', { name: 'Move' }).click()
  await page.getByRole('menuitem', { name: 'Website' }).click()
  await expect(page.getByText('Moved to Website · 2 items')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  await page.getByRole('link', { name: 'Website', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Todo' }).locator('[data-item]')).toHaveCount(2)
})

test('a selection in My work labels items, restores their order and ends with the page', async ({
  page,
}) => {
  await startProject(page)
  for (const title of ['One', 'Two', 'Three']) await add(page, title)
  await page.getByRole('link', { name: 'List', exact: true }).click()
  const row = (name: string) => page.getByRole('link', { name, exact: true })
  const bar = page.getByRole('toolbar', { name: 'Selected items' })
  await row('WEB-1 One').focus()
  await page.keyboard.press('v')
  await page.keyboard.press('Shift+J')
  await page.keyboard.press('a')
  await page.getByRole('menuitem', { name: 'Tester' }).click()
  await expect(page.getByText('Assigned to Tester · 2 items')).toBeVisible()

  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: 'Select items in No date' }).click()
  await page.getByRole('checkbox', { name: 'Select all in No date' }).click()
  await bar.getByRole('button', { name: 'Labels' }).click()
  await page.getByRole('button', { name: 'New label' }).click()
  await page.getByLabel('Label name').fill('Bug')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('checkbox', { name: 'Bug' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Labels updated · 2 items')).toBeVisible()
  await bar.getByRole('button', { name: 'Mark as done' }).click()
  await expect(page.getByText('Completed · 2 items')).toBeVisible()
  await expect(row('WEB-1 One')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row('WEB-1 One')).toBeVisible()

  await page.getByRole('link', { name: 'Website', exact: true }).click()
  await page.getByRole('link', { name: 'List', exact: true }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.locator('main [data-item]')).toContainText(['One', 'Two', 'Three'])
  await expect(page.locator('main').getByText('Bug')).toHaveCount(2)
  // With nothing selected, a shortcut does not fall back to the focused row.
  await row('WEB-1 One').focus()
  await page.keyboard.press('v')
  await expect(bar).toContainText('1 selected')
  await page.keyboard.press('v')
  await expect(bar).toContainText('0 selected')
  await page.keyboard.press('x')
  await page.keyboard.press('p')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Todo 3' })).toBeVisible()
})

test('issues can be snoozed for a time or indefinitely, hidden on board and list, and collapsed in My work', async ({
  page,
}) => {
  await startProject(page)
  await page.getByRole('link', { name: 'My work', exact: true }).click()
  await page.keyboard.press('c')
  const entry = page.getByRole('textbox', { name: 'New issue or todo' })
  await entry.fill('Wait for legal #website @me 2020-01-02')
  await entry.press('Shift+Enter')
  await expect(entry).toHaveValue('')
  await entry.fill('Follow up with vendor #website @me')
  await entry.press('Enter')

  const row = (name: string) => page.getByRole('link', { name })
  await expect(row('WEB-1 Wait for legal')).toBeVisible()
  await expect(row('WEB-2 Follow up with vendor')).toBeVisible()
  await expect(page.getByRole('definition')).toHaveText(['2', '1', '0', '0'])

  // Snooze WEB-1 indefinitely using the H shortcut.
  await row('WEB-1 Wait for legal').focus()
  await page.keyboard.press('h')
  await page.getByRole('menuitem', { name: 'Indefinitely' }).click()
  await expect(page.getByText('Snoozed indefinitely')).toBeVisible()
  await expect(page.getByRole('definition')).toHaveText(['1', '0', '0', '0'])
  await expect(page.locator('[data-group="Snoozed"] summary')).toHaveText('Snoozed · 1')

  // Snooze WEB-2 for a custom date and time via the Snooze popover.
  await row('WEB-2 Follow up with vendor').click()
  const panel = details(page)
  await panel.getByRole('button', { name: /Snooze:/ }).click()
  await page.getByRole('menuitem', { name: 'Pick date and time…' }).click()
  await page.getByRole('textbox', { name: 'Snooze date' }).fill('2099-04-04')
  await page.getByRole('textbox', { name: 'Snooze time' }).fill('09:30')
  await page.getByRole('button', { name: 'Snooze', exact: true }).click()
  await expect(page.getByText(/Snoozed until/)).toBeVisible()
  await expect(panel.getByRole('button', { name: /Snooze: Until/ })).toBeVisible()
  await expect(page.locator('[data-group="Snoozed"] summary')).toHaveText('Snoozed · 2')

  // Project board hides snoozed issues by default and reveals them under the Snoozed tab.
  await page.getByRole('link', { name: 'Website', exact: true }).click()
  await expect(page.getByRole('button', { name: 'WEB-1 Wait for legal' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'WEB-2 Follow up with vendor' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Snoozed · 2' }).click()
  await expect(page.getByRole('button', { name: 'WEB-1 Wait for legal' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'WEB-2 Follow up with vendor' })).toBeVisible()

  // Unsnooze WEB-1 from its side panel and verify activity + return to active list.
  await page.getByRole('button', { name: 'WEB-1 Wait for legal' }).click()
  await expect(details(page)).toContainText('snoozed indefinitely')
  await details(page)
    .getByRole('button', { name: /Snooze: Indefinitely/ })
    .click()
  await page.getByRole('menuitem', { name: 'Unsnooze' }).click()
  await expect(page.getByText('Unsnoozed')).toBeVisible()
  await page.getByRole('link', { name: 'All issues', exact: true }).click()
  await expect(page.getByRole('button', { name: 'WEB-1 Wait for legal' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'WEB-2 Follow up with vendor' })).toHaveCount(0)
})
