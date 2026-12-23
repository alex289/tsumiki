import { expect, test } from '@playwright/test'
import { register } from './passkey'

test('two accounts can share a workspace and switch back to Personal', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const email = crypto.randomUUID() + '@example.org'
  const partner = crypto.randomUUID() + '@example.org'
  await register(page, email)
  await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create workspace' })
  await expect(dialog.getByLabel('Workspace name')).toBeFocused()
  await expect(page).toHaveURL('/')
  await dialog.getByLabel('Workspace name').fill('Open Source')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
  await expect(page).toHaveURL('/')
  await page.getByRole('button', { name: 'Switch workspace, Open Source' }).click()
  await page.getByRole('menuitem', { name: 'Invite members' }).click()
  await page.getByLabel('Invite by email address').fill(partner)
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = await page.getByLabel('Share this link', { exact: false }).inputValue()
  const guest = await browser.newPage()
  try {
    await register(guest, partner, link)
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
    await expect(guest.getByText(email)).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Create invite link' })).toHaveCount(0)
    await guest.getByRole('button', { name: 'Switch workspace, Open Source' }).click()
    await guest.getByRole('menuitem', { name: /Personal/ }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeVisible()
    await expect(guest.getByText(email)).toHaveCount(0)
    // Watch a different workspace while the guest stays in Personal.
    const inbox = guest.getByRole('link', { name: 'Inbox', exact: true })
    await inbox.click()
    await expect(guest.getByText('Your inbox is empty')).toBeVisible()
    await page.getByRole('link', { name: 'Todos', exact: true }).click()
    const box = page.getByRole('textbox', { name: 'New todo' })
    await box.fill('Review draft')
    await box.press('Enter')
    await page.getByRole('button', { name: 'Review draft' }).click()
    await page.getByLabel('Title', { exact: true }).fill('Review draft @' + partner)
    await page.getByRole('button', { name: 'Save todo' }).click()
    await expect(inbox).toContainText('1')
    await guest.getByRole('button', { name: 'Mentions' }).click()
    await expect(guest.getByRole('article')).toContainText('Review draft')
    await guest.getByRole('button', { name: 'Mark all as read' }).click()
    await expect(inbox).toHaveText('Inbox')
    await guest.getByRole('link', { name: 'Todos', exact: true }).click()
    await expect(guest.getByText('No todos yet')).toBeVisible()
    await guest.getByRole('button', { name: 'All workspaces' }).click()
    await expect(guest.getByRole('button', { name: /Review draft/ })).toBeVisible()
    await guest.getByRole('link', { name: 'Settings', exact: true }).click()
    await guest.getByLabel('Time zone').fill('Berlin')
    await guest.getByRole('option', { name: 'Europe/Berlin' }).click()
    await guest.getByRole('button', { name: 'Save profile' }).click()
    await expect(guest.getByText('Saved', { exact: true })).toBeVisible()
    await guest.reload()
    await expect(guest.getByLabel('Time zone')).toHaveValue('Europe/Berlin')
    await expect(guest.getByRole('main').getByText('Sign out')).toHaveCount(0)
    await guest.getByRole('button', { name: /Account menu/ }).click()
    await guest.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(guest.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    const signIn = guest.getByRole('button', { name: 'Sign in with passkey' })
    await guest.getByLabel('Email', { exact: true }).fill(email)
    await signIn.click()
    await expect(guest.getByRole('alert')).toContainText('passkey for this email')
    await guest.getByLabel('Email', { exact: true }).fill(partner.toUpperCase())
    await signIn.click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeEnabled()
    await guest.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(guest.getByLabel('Time zone')).toHaveValue('Europe/Berlin')
  } finally {
    await guest.close()
  }
})

test('an owner cancels an invitation and removes a member who has the app open', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const partner = crypto.randomUUID() + '@example.org'
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByLabel('Workspace name').fill('Team')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Team' })).toBeVisible()
  await expect(page).toHaveURL('/')
  await page.getByRole('button', { name: 'Switch workspace, Team' }).click()
  await page.getByRole('menuitem', { name: 'Invite members' }).click()
  const invite = async () => {
    await page.getByLabel('Invite by email address').fill(partner)
    await page.getByRole('button', { name: 'Create invite link' }).click()
    return page.getByLabel('Share this link', { exact: false }).inputValue()
  }
  await invite()
  const cancel = page.getByRole('button', { name: 'Cancel invitation for ' + partner })
  await cancel.click()
  await expect(cancel).toHaveCount(0)
  const link = await invite()
  const guest = await browser.newPage()
  try {
    await register(guest, partner, link)
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Team' })).toBeVisible()
    await page.reload()
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Remove ' + partner }).click()
    await expect(page.getByText(partner)).toHaveCount(0)
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeVisible({
      timeout: 15000,
    })
  } finally {
    await guest.close()
  }
})

test('canceling workspace creation keeps the current page and restores focus on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('link', { name: 'Todos' }).click()
  const trigger = page.getByRole('button', { name: 'Switch workspace, Personal' })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByLabel('Workspace name').fill('  ')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('alert')).toHaveText('Enter a workspace name.')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page).toHaveURL('/todos')
})
