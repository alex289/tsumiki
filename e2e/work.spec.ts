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
