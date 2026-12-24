import { expect, test, type Page } from '@playwright/test'
import { openAccountPage, startProject } from './helpers'
import { register } from './passkey'

// Draws a wide image with a red middle and blue sides, so a wrong crop would show blue.
async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 300
    const context = canvas.getContext('2d')!
    context.fillStyle = '#00f'
    context.fillRect(0, 0, 900, 300)
    context.fillStyle = '#f00'
    context.fillRect(300, 0, 300, 300)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  return { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }
}

test('project and workspace icons are uploaded, cropped, kept private and removed', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  await startProject(page)
  const file = await picture(page)
  const project = page.getByRole('link', { name: /Website/ }).first()
  await expect(project.locator('img')).toHaveCount(0)
  await page.getByRole('button', { name: 'Project settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Project settings' })
  await dialog.getByLabel('Choose project icon').setInputFiles({
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  })
  await expect(dialog.getByRole('alert')).toContainText('Cannot read this image')
  await dialog.getByLabel('Choose project icon').setInputFiles(file)
  await expect(dialog.getByRole('button', { name: 'Replace icon' })).toBeVisible()
  const icon = dialog.locator('img')
  await expect(icon).toBeVisible()
  const { size, left, right } = await icon.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = img.naturalWidth
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    const red = (x: number) => {
      const [r, , b] = context.getImageData(x, 100, 1, 1).data
      return r > 200 && b < 60
    }
    const { naturalWidth: width, naturalHeight: height } = img
    return { size: [width, height], left: red(5), right: red(width - 6) }
  })
  expect({ size, left, right }).toEqual({ size: [256, 256], left: true, right: true })

  const url = (await icon.getAttribute('src'))!
  const response = await page.request.get(url)
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('private, no-cache')
  const headers = { 'if-none-match': response.headers().etag }
  const again = await page.request.get(url, { headers })
  expect(again.status()).toBe(304)
  expect(again.headers()['content-security-policy']).toContain('sandbox')
  expect(response.headers()['content-security-policy']).toContain('sandbox')
  expect(response.headers()['x-content-type-options']).toBe('nosniff')
  const stranger = await browser.newPage()
  try {
    expect((await stranger.request.get(url)).status()).toBe(404)
    await register(stranger, crypto.randomUUID() + '@example.org')
    expect((await stranger.request.get(url)).status()).toBe(404)
    expect((await stranger.request.get(url, { headers })).status()).toBe(404)
  } finally {
    await stranger.close()
  }

  await page.keyboard.press('Escape')
  await expect(project.locator('img')).toHaveAttribute('src', url)
  await page.getByRole('button', { name: 'Project settings' }).click()
  await dialog.getByRole('button', { name: 'Remove icon' }).click()
  await expect(dialog.getByRole('button', { name: 'Upload icon' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(project.locator('img')).toHaveCount(0)

  await openAccountPage(page, 'Settings')
  await page.getByRole('link', { name: 'Workspace', exact: true }).click()
  await page.getByLabel('Choose workspace icon').setInputFiles(file)
  const workspace = page.getByRole('button', { name: 'Switch workspace, Personal' })
  await expect(workspace.locator('img')).toHaveAttribute('src', /^\/api\/files\//)
  await page.reload()
  await expect(workspace.locator('img')).toBeVisible()
  await page.getByRole('button', { name: 'Remove icon' }).click()
  await expect(workspace.locator('img')).toHaveCount(0)
})
