import { expect, test } from '@playwright/test'

test('two accounts can share a workspace and switch back to Personal', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const email = crypto.randomUUID() + '@example.org'
  const partner = crypto.randomUUID() + '@example.org'
  const password = 'testing-login-42'
  await page.goto('/')
  const signUp = page.getByRole('button', { name: 'Create account', exact: true })
  await expect(page.getByRole('heading')).toBeVisible()
  if (await page.getByRole('heading', { name: 'Sign in' }).isVisible()) await signUp.click()
  await page.getByLabel('Name', { exact: true }).fill('Alex')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await signUp.click()
  await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByLabel('Workspace name').fill('Open Source')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
  await page.getByLabel('Invite by email address').fill(partner)
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = await page.getByLabel('Share this link', { exact: false }).inputValue()
  const guest = await browser.newPage()
  try {
    await guest.goto(link)
    await guest.getByLabel('Name', { exact: true }).fill('Robin')
    await guest.getByLabel('Email', { exact: true }).fill(partner)
    await guest.getByLabel('Password', { exact: true }).fill(password)
    await guest.getByRole('button', { name: 'Create account', exact: true }).click()
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
    await expect(guest.getByText(email)).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Create invite link' })).toHaveCount(0)
    await guest.getByRole('button', { name: 'Switch workspace, Open Source' }).click()
    await guest.getByRole('menuitem', { name: /Personal/ }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeVisible()
    await expect(guest.getByText(email)).toHaveCount(0)
    await guest.getByLabel('Time zone').fill('Europe/Berlin')
    await guest.getByRole('button', { name: 'Save profile' }).click()
    await expect(guest.getByText('Saved', { exact: true })).toBeVisible()
    await guest.reload()
    await expect(guest.getByLabel('Time zone')).toHaveValue('Europe/Berlin')
    await guest.getByRole('button', { name: 'Sign out' }).click()
    await expect(guest.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  } finally {
    await guest.close()
  }
})
