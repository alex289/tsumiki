import { expect, type Page } from '@playwright/test'

export async function register(page: Page, email: string, url = '/') {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  await page.goto(url)
  await expect(page.getByRole('heading')).toBeVisible()
  if (url !== '/')
    await expect(
      page.getByText('Use the email address that received this invitation.'),
    ).toBeVisible()
  else if (await page.getByRole('heading', { name: 'Sign in' }).isVisible()) {
    await page.getByRole('button', { name: 'Create account', exact: true }).click()
  }
  await page.getByLabel('Name', { exact: true }).fill('Tester')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await expect(page.getByLabel('Password')).toHaveCount(0)
  await page.getByRole('button', { name: 'Create passkey' }).click()
  await expect(
    page.getByRole('heading', { name: url === '/' ? 'My work' : 'Workspace invitation' }),
  ).toBeVisible({ timeout: 15000 })
  if (url === '/')
    // The page is only interactive once a cold development server has compiled its scripts.
    await expect(page.getByRole('button', { name: 'New issue or todo' })).toBeEnabled({
      timeout: 15000,
    })
}
