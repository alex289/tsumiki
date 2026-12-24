import { expect, test, type Page } from '@playwright/test'
import { createProject, openAccountPage } from './helpers'
import { register } from './passkey'

const picture = 'https://company.fixture.example/avatar.png'
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
// Answers as the sign-in page of the provider and returns to Tsumiki right away.
async function providerSession(page: Page, profile: object) {
  await page.route('https://*.fixture.example/authorize*', (route) => {
    const request = new URL(route.request().url()).searchParams
    const target = new URL(request.get('redirect_uri')!)
    target.searchParams.set('state', request.get('state')!)
    target.searchParams.set('code', JSON.stringify({ ...profile, nonce: request.get('nonce') }))
    return route.fulfill({ status: 302, headers: { location: target.href } })
  })
  await page.route(picture, (route) => route.fulfill({ contentType: 'image/png', body: pixel }))
}

test('two providers sign in to separate accounts and show the profile image', async ({ page }) => {
  const sub = crypto.randomUUID()
  const email = sub + '@example.org'
  await providerSession(page, { sub, email, email_verified: true, name: 'Casey Lin', picture })
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^Continue with/ })).toHaveText([
    'Continue with Company login',
    'Continue with Partner',
  ])
  await expect(page.getByText('Last used')).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue with Company login' }).click()
  const menu = page.getByRole('button', { name: 'Account menu, Casey Lin' })
  await expect(menu.locator('img')).toHaveAttribute('src', picture)
  const workspace = page.getByRole('button', { name: 'Switch workspace, Personal' })
  await expect(workspace.locator('img')).toHaveAttribute('src', picture)
  await openAccountPage(page, 'Settings')
  await expect(page.getByRole('main').locator('img')).toHaveAttribute('src', picture)
  await openAccountPage(page, 'Sign out')
  const lastUsed = page.getByRole('button', { name: 'Last used' })
  await expect(lastUsed).toHaveText('Continue with Company loginLast used')
  // The same address at the other provider must not open this account.
  await page.getByRole('button', { name: 'Continue with Partner' }).click()
  await expect(page.getByRole('alert')).toContainText('already exists')
  await expect(lastUsed).toHaveText('Continue with Company loginLast used')
  await page.getByRole('button', { name: 'Continue with Company login' }).click()
  await expect(menu).toBeVisible()
  await expect(page).toHaveURL('/')
})

test('the login screen marks a passkey as the last used method', async ({ page }) => {
  const email = crypto.randomUUID() + '@example.org'
  await register(page, email)
  await openAccountPage(page, 'Sign out')
  const lastUsed = page.getByRole('button', { name: 'Last used' })
  await expect(lastUsed).toHaveText('Sign in with passkeyLast used')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(lastUsed).toHaveCount(0)
  await page.getByRole('button', { name: 'Already have an account? Sign in' }).click()
  await page.getByLabel('Email', { exact: true }).fill(email)
  await lastUsed.click()
  await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible()
})

test('workspaces and projects can be renamed', async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await createProject(page)
  await page.getByRole('button', { name: 'Project settings' }).click()
  await page.getByLabel('Project name').fill('Landing page')
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('Saved')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Landing page', exact: true })).toBeVisible()
  await openAccountPage(page, 'Settings')
  // The server sets the mode in this setup, so there is nothing to choose.
  await expect(page.getByLabel('Registration')).toHaveCount(0)
  await page.getByRole('link', { name: 'Workspace', exact: true }).click()
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Create workspace' }),
  ).toHaveCount(0)
  await page.getByLabel('Workspace name').fill('Home')
  await page.getByRole('button', { name: 'Rename workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Home' })).toBeVisible()
})
