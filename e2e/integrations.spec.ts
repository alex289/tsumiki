import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { test, expect, type Page } from '@playwright/test'
import { createProject, openAccountPage, openIssueForm } from './helpers'
import { register } from './passkey'
import { choose } from './select'

type StubbedNotification = {
  title: string
  options?: NotificationOptions
  closed: boolean
}

async function stubNotifications(page: Page, initial: NotificationPermission = 'default') {
  await page.addInitScript((initialPermission: NotificationPermission) => {
    const key = '__tsumiki_test_notification_permission'
    const stored = window.sessionStorage.getItem(key) as NotificationPermission | null
    let permission: NotificationPermission = stored ?? initialPermission
    const records: Array<{
      title: string
      options?: NotificationOptions
      closed: boolean
      instance: { onclick: ((this: Notification, ev: Event) => unknown) | null }
    }> = []

    class MockNotification {
      static get permission() {
        return permission
      }
      static async requestPermission() {
        permission = 'granted'
        window.sessionStorage.setItem(key, permission)
        return permission
      }
      title: string
      options?: NotificationOptions
      onclick: ((this: Notification, ev: Event) => unknown) | null = null
      private record: (typeof records)[number]
      constructor(title: string, options?: NotificationOptions) {
        this.title = title
        this.options = options
        this.record = { title, options, closed: false, instance: this }
        records.push(this.record)
      }
      close() {
        this.record.closed = true
      }
    }

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: MockNotification,
    })
    Object.defineProperty(window, '__mockNotifications', {
      configurable: true,
      value: {
        list: () => records.map((r) => ({ title: r.title, options: r.options, closed: r.closed })),
        click: (index: number) => {
          const item = records[index]
          item?.instance.onclick?.call(item.instance as unknown as Notification, new Event('click'))
        },
      },
    })
  }, initial)
}

async function listNotifications(page: Page): Promise<StubbedNotification[]> {
  return page.evaluate(() =>
    (
      window as unknown as {
        __mockNotifications: { list: () => StubbedNotification[] }
      }
    ).__mockNotifications.list(),
  )
}

async function clickNotification(page: Page, index: number) {
  await page.evaluate((i) => {
    ;(
      window as unknown as {
        __mockNotifications: { click: (index: number) => void }
      }
    ).__mockNotifications.click(i)
  }, index)
}

test('create an API key, use it at the advertised endpoint and revoke access', async ({
  page,
  request,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await openAccountPage(page, 'Settings')
  await page.getByRole('link', { name: 'Notifications' }).click()
  await expect(page.getByLabel('Reminders · Inbox')).toBeChecked()
  await page.locator('header').getByRole('link', { name: 'Integrations' }).click()
  await page.getByRole('button', { name: 'New API key' }).click()
  await page.getByLabel('Key name').fill('CI')
  await page.getByRole('button', { name: 'Create key' }).click()
  const key = await page.getByLabel('API key', { exact: true }).inputValue()
  expect(key).toMatch(/^tsk_/)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.reload()
  await expect(page.getByText('CI', { exact: true })).toBeVisible()
  await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0)
  const endpoint = await page.getByLabel('Endpoint', { exact: true }).inputValue()
  const tools = () =>
    request.post(endpoint, {
      headers: { authorization: 'Bearer ' + key, accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', method: 'tools/list', id: 1 },
    })
  const reply = await tools()
  expect(reply.status()).toBe(200)
  expect(await reply.text()).toContain('list_projects')
  await page.getByRole('button', { name: /CI.*API key/ }).click()
  await page.getByRole('button', { name: 'Revoke CI' }).click()
  await page.getByRole('button', { name: 'Revoke access' }).click()
  await expect(page.getByText('No connections in this workspace.')).toBeVisible()
  expect((await tools()).status()).toBe(401)
})

test('change the workspaces of an existing API key', async ({ page }) => {
  test.setTimeout(60000)
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('button', { name: /^Switch workspace/ }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByRole('dialog').getByLabel('Workspace name').fill('Work')
  await page.getByRole('dialog').getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Work' })).toBeVisible()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Website')
  await page.getByLabel('Project key').fill('web')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()

  await page.goto('/settings/integrations')
  await page.getByRole('button', { name: 'New API key' }).click()
  const inspector = page.getByRole('complementary', { name: 'Integration inspector' })
  const personal = inspector.getByRole('checkbox', { name: 'Personal' })
  const project = inspector.getByRole('combobox', { name: 'Project access' })
  await expect(inspector.getByRole('checkbox', { name: 'Work' })).toBeDisabled()
  await expect(personal).not.toBeChecked()
  await inspector.getByLabel('Key name').fill('CI')
  await choose(page, project, 'Website')
  await expect(personal).toBeDisabled()
  await inspector.getByRole('button', { name: 'Create key' }).click()
  await page.getByRole('button', { name: 'Done' }).click()

  const row = page.getByRole('button', { name: /CI.*API key/ })
  await expect(row).toContainText('Website')
  await inspector.getByRole('button', { name: 'Edit access' }).click()
  await choose(page, project, 'Entire workspace')
  await personal.click()
  await expect(project).toHaveCount(0)
  await inspector.getByRole('button', { name: 'Save' }).click()
  await expect(inspector.getByText('Personal and Work', { exact: true })).toBeVisible()
  await expect(row).toContainText('2 workspaces')

  await page.reload()
  await row.click()
  await inspector.getByRole('button', { name: 'Edit access' }).click()
  await expect(personal).toBeChecked()
  await personal.click()
  await inspector.getByRole('checkbox', { name: 'Work' }).click()
  await expect(inspector.getByRole('button', { name: 'Save' })).toBeDisabled()
  await personal.click()
  await inspector.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Access updated.')).toBeVisible()
  await expect(page.getByText('No connections in this workspace.')).toBeVisible()
})

test('manage a filtered Discord destination without revealing its URL', async ({ page }) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.goto('/settings/integrations')
  await page.getByRole('button', { name: 'Add destination' }).click()
  const inspector = page.getByRole('complementary', { name: 'Integration inspector' })
  await inspector.getByRole('button', { name: /Discord/ }).click()
  await inspector.getByLabel('Destination name').fill('Releases')
  await choose(
    page,
    inspector.getByRole('combobox', { name: 'Send notifications for' }),
    'Entire workspace',
  )
  await inspector
    .getByLabel('Discord webhook URL')
    .fill('https://discord.com/api/webhooks/1234/fake-token')
  await inspector.getByRole('checkbox', { name: 'Comments', exact: true }).check()
  await inspector.getByRole('button', { name: 'Save destination' }).click()
  await expect(page.getByRole('button', { name: /Releases/ })).toBeVisible()
  await expect(inspector.getByText('Comments', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Releases/ }).click()
  await inspector.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(inspector.getByLabel('Discord webhook URL')).toHaveCount(0)
  page.once('dialog', (dialog) => dialog.accept())
  await inspector.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('Destination removed.')).toBeVisible()
})

test('add a Signal destination and send a test message through the gateway', async ({ page }) => {
  const received: unknown[] = []
  const gateway = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push({ path: req.url, ...JSON.parse(body) })
    res.writeHead(201).end()
  })
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve))
  try {
    const address = gateway.address()
    if (!address || typeof address === 'string') throw Error('Missing port')
    await register(page, crypto.randomUUID() + '@example.org')
    await page.goto('/settings/integrations')
    await page.getByRole('button', { name: 'Add destination' }).click()
    const inspector = page.getByRole('complementary', { name: 'Integration inspector' })
    await inspector.getByRole('button', { name: /Signal/ }).click()
    await inspector.getByLabel('Destination name').fill('Phone')
    await inspector.getByLabel('Signal gateway URL').fill('http://127.0.0.1:' + address.port)
    await inspector.getByLabel('Sender number').fill('0202 555 0100')
    await inspector.getByLabel('Recipient').fill('+1 202 555 0101')
    await inspector.getByRole('button', { name: 'Save destination' }).click()
    await expect(inspector.getByRole('alert')).toContainText('sender and recipient')
    await inspector.getByLabel('Sender number').fill('+1 202 555 0100')
    await inspector.getByRole('button', { name: 'Save destination' }).click()
    await expect(page.getByText('Personal · Signal · 127.0.0.1')).toBeVisible()
    await inspector.getByRole('button', { name: 'Send test' }).click()
    await expect(inspector.getByText('Test message sent.')).toBeVisible()
    expect(received).toEqual([
      expect.objectContaining({
        path: '/v2/send',
        number: '+12025550100',
        recipients: ['+12025550101'],
        message: expect.stringContaining('Test notification for Phone'),
      }),
    ])
    await page.goto('/settings#alerts')
    await expect(page.getByLabel('Mentions · Signal')).toBeChecked()
  } finally {
    gateway.closeAllConnections()
    gateway.close()
  }
})

test('integrations inspector closes on Escape and hides admin-only sections from members', async ({
  page,
  browser,
}) => {
  const ownerEmail = crypto.randomUUID() + '@example.org'
  const memberEmail = crypto.randomUUID() + '@example.org'
  await register(page, ownerEmail)
  await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByLabel('Workspace name').fill('Team Hub')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Team Hub' })).toBeVisible()

  await page.goto('/settings/integrations')
  await expect(page.getByRole('region', { name: 'Issue sync' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Notification channels' })).toBeVisible()
  const inspector = page.getByRole('complementary', { name: 'Integration inspector' })
  await page.getByRole('button', { name: 'Add destination' }).click()
  await expect(inspector).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(inspector).toHaveCount(0)

  await page.getByRole('button', { name: 'Switch workspace, Team Hub' }).click()
  await page.getByRole('menuitem', { name: 'Invite members' }).click()
  await page.getByLabel('Invite by email address').fill(memberEmail)
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const inviteLink = await page.getByLabel('Share this link', { exact: false }).inputValue()

  const member = await browser.newPage()
  try {
    await register(member, memberEmail, inviteLink)
    await member.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(member.getByRole('button', { name: 'Switch workspace, Team Hub' })).toBeVisible()
    await member.goto('/settings/integrations')
    await expect(member.getByRole('region', { name: 'Notification channels' })).toBeVisible()
    await expect(member.getByRole('region', { name: 'Issue sync' })).toHaveCount(0)
    await member.getByRole('button', { name: 'Add integration' }).click()
    const memberInspector = member.getByRole('complementary', { name: 'Integration inspector' })
    await expect(memberInspector).toBeVisible()
    await expect(memberInspector.getByText('Issue sync')).toHaveCount(0)
  } finally {
    await member.close()
  }
})

test('notification preferences persist independently and unconfigured channels stay off', async ({
  page,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await openAccountPage(page, 'Settings')
  await page.getByRole('link', { name: 'Notifications' }).click()
  const inbox = page.getByLabel('Mentions · Inbox')
  await expect(inbox).toBeChecked()
  for (const channel of ['Discord', 'Signal', 'Webhook']) {
    const box = page.getByLabel('Mentions · ' + channel)
    await expect(box).toBeDisabled()
    await expect(box).not.toBeChecked()
  }
  await inbox.uncheck()
  await page.getByRole('button', { name: 'Save notifications' }).click()
  await expect(page.getByText('Notifications saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Reminders · Inbox')).toBeChecked()
  await expect(inbox).not.toBeChecked()
})

test('private calendar works without a browser session until revoked', async ({
  page,
  request,
}) => {
  await register(page, crypto.randomUUID() + '@example.org')
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Create calendar link' }).click()
  const url = await page.getByLabel('Private calendar URL').inputValue()
  const feed = await request.get(url)
  expect(feed.headers()['content-type']).toContain('text/calendar')
  expect(await feed.text()).toContain('BEGIN:VCALENDAR')
  await page.reload()
  await expect(page.getByLabel('Private calendar URL')).toHaveCount(0)
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Revoke calendar link' }).click()
  await expect(page.getByRole('button', { name: 'Create calendar link' })).toBeVisible()
  expect((await request.get(url)).status()).toBe(404)
})

test('enable browser notifications, send a test notification and persist event preferences', async ({
  page,
}) => {
  await stubNotifications(page, 'default')
  await register(page, crypto.randomUUID() + '@example.org')
  await openAccountPage(page, 'Settings')
  await page.getByRole('link', { name: 'Notifications' }).click()

  const mentionsBrowser = page.getByLabel('Mentions · Browser')
  const remindersBrowser = page.getByLabel('Reminders · Browser')
  await expect(mentionsBrowser).toBeDisabled()
  await expect(mentionsBrowser).not.toBeChecked()

  await page.getByRole('button', { name: 'Enable browser notifications' }).click()
  await expect(mentionsBrowser).toBeEnabled()
  await expect(mentionsBrowser).toBeChecked()
  await expect(remindersBrowser).toBeChecked()

  await page.getByRole('button', { name: 'Send test notification' }).click()
  await expect
    .poll(() => listNotifications(page))
    .toEqual([
      expect.objectContaining({
        title: 'Tsumiki',
        options: expect.objectContaining({
          body: 'Browser notifications are working.',
          icon: '/icons/tsumiki-192.png',
        }),
      }),
    ])

  await mentionsBrowser.uncheck()
  await page.getByRole('button', { name: 'Save notifications' }).click()
  await expect(page.getByText('Notifications saved')).toBeVisible()

  await page.reload()
  await expect(mentionsBrowser).toBeEnabled()
  await expect(mentionsBrowser).not.toBeChecked()
  await expect(remindersBrowser).toBeChecked()

  await page.getByRole('button', { name: 'Turn off' }).click()
  await expect(remindersBrowser).toBeDisabled()
  await expect(remindersBrowser).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Send test notification' })).toHaveCount(0)
})

test('deliver live browser notifications over SSE and open the target on click', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const ownerEmail = crypto.randomUUID() + '@example.org'
  const partner = crypto.randomUUID() + '@example.org'
  await register(page, ownerEmail)
  await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
  await page.getByRole('menuitem', { name: 'Create workspace' }).click()
  await page.getByLabel('Workspace name').fill('Open Source')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
  await page.getByRole('button', { name: 'Switch workspace, Open Source' }).click()
  await page.getByRole('menuitem', { name: 'Invite members' }).click()
  await page.getByLabel('Invite by email address').fill(partner)
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = await page.getByLabel('Share this link', { exact: false }).inputValue()
  await createProject(page, 'Website', 'web')

  const guest = await browser.newPage()
  try {
    await stubNotifications(guest, 'default')
    await register(guest, partner, link)
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()

    // Enable browser notifications in Settings, then switch back to Personal to verify
    // cross-workspace live delivery and click navigation.
    await openAccountPage(guest, 'Settings')
    await guest.getByRole('link', { name: 'Notifications' }).click()
    await guest.getByRole('button', { name: 'Enable browser notifications' }).click()
    await expect(guest.getByRole('button', { name: 'Send test notification' })).toBeVisible()

    await guest.getByRole('button', { name: 'Switch workspace, Open Source' }).click()
    const personalEvents = guest.waitForResponse((r) =>
      r.url().includes('/api/events?workspaceId=personal-'),
    )
    await guest.getByRole('menuitem', { name: /Personal/ }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeVisible()
    await personalEvents
    // Ensure the baseline cursor has initialized on the new workspace mount.
    await expect(guest.getByRole('button', { name: /Account menu/ })).toBeEnabled()

    // Owner mentions guest in a Website project issue.
    await openIssueForm(page, 'Ship browser alerts')
    await page.getByLabel('Description').fill('Please review @' + partner)
    await page.getByRole('button', { name: 'Create issue' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // Guest receives the live browser notification over SSE.
    await expect
      .poll(() => listNotifications(guest))
      .toEqual([
        expect.objectContaining({
          title: 'WEB-1 · Ship browser alerts',
          options: expect.objectContaining({
            body: expect.stringContaining(
              'mentioned you: Ship browser alerts Please review @' + partner,
            ),
            icon: '/icons/tsumiki-192.png',
            tag: expect.any(String),
          }),
          closed: false,
        }),
      ])

    // Clicking the notification closes it, switches workspace and opens the issue.
    await clickNotification(guest, 0)
    await expect(guest).toHaveURL(/\/issues\?project=.*&issue=/)
    await expect(guest.getByRole('button', { name: 'Switch workspace, Open Source' })).toBeVisible()
    await expect(guest.getByRole('textbox', { name: 'Title' })).toHaveValue('Ship browser alerts')
  } finally {
    await guest.close()
  }
})

test('deliver encrypted Web Push notifications even after the recipient closes the tab', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  const client = createECDH('prime256v1')
  client.generateKeys()
  const uaPublic = client.getPublicKey()
  const uaPrivate = client.getPrivateKey()
  const authSecret = randomBytes(16)

  const received: Array<{
    authorization?: string
    encoding?: string
    payload: { title: string; body: string; url: string; tag?: string }
  }> = []

  function decryptPush(encrypted: Buffer) {
    const salt = encrypted.subarray(0, 16)
    const idlen = encrypted.readUInt8(20)
    const asPublic = encrypted.subarray(21, 21 + idlen)
    const body = encrypted.subarray(21 + idlen)
    const ciphertext = body.subarray(0, body.length - 16)
    const authTag = body.subarray(body.length - 16)
    const ecdh = createECDH('prime256v1')
    ecdh.setPrivateKey(uaPrivate)
    const shared = ecdh.computeSecret(asPublic)
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
    const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32))
    const cek = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    )
    const nonce = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
    )
    const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
    decipher.setAuthTag(authTag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8')) as {
      title: string
      body: string
      url: string
      tag?: string
    }
  }

  const pushServer = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks)
    received.push({
      authorization: req.headers.authorization,
      encoding: req.headers['content-encoding'],
      payload: decryptPush(body),
    })
    res.writeHead(201).end()
  })
  await new Promise<void>((resolve) => pushServer.listen(0, '127.0.0.1', resolve))

  const address = pushServer.address()
  if (!address || typeof address === 'string') throw Error('Missing push server port')
  const endpoint = `http://127.0.0.1:${address.port}/push/sub-1`

  const ownerEmail = crypto.randomUUID() + '@example.org'
  const partner = crypto.randomUUID() + '@example.org'
  const guestContext = await browser.newContext()
  try {
    await register(page, ownerEmail)
    await page.getByRole('button', { name: 'Switch workspace, Personal' }).click()
    await page.getByRole('menuitem', { name: 'Create workspace' }).click()
    await page.getByLabel('Workspace name').fill('Mobile Team')
    await page.getByRole('button', { name: 'Create workspace' }).click()
    await expect(page.getByRole('button', { name: 'Switch workspace, Mobile Team' })).toBeVisible()
    await page.getByRole('button', { name: 'Switch workspace, Mobile Team' }).click()
    await page.getByRole('menuitem', { name: 'Invite members' }).click()
    await page.getByLabel('Invite by email address').fill(partner)
    await page.getByRole('button', { name: 'Create invite link' }).click()
    const link = await page.getByLabel('Share this link', { exact: false }).inputValue()
    await createProject(page, 'Website', 'web')

    const guest = await guestContext.newPage()
    await stubNotifications(guest, 'default')
    await guest.addInitScript(
      ({ endpoint, p256dh, auth }: { endpoint: string; p256dh: number[]; auth: number[] }) => {
        const subKey = '__tsumiki_test_push_sub'
        const vapidKeyStore = '__tsumiki_test_push_vapid'
        const makeSub = () => {
          const savedVapid = window.sessionStorage.getItem(vapidKeyStore)
          const appKey = savedVapid
            ? new Uint8Array(JSON.parse(savedVapid) as number[]).buffer
            : null
          return {
            endpoint,
            options: { userVisibleOnly: true, applicationServerKey: appKey },
            getKey: (name: PushEncryptionKeyName) =>
              name === 'p256dh'
                ? new Uint8Array(p256dh).buffer
                : name === 'auth'
                  ? new Uint8Array(auth).buffer
                  : null,
            unsubscribe: async () => {
              window.sessionStorage.removeItem(subKey)
              window.sessionStorage.removeItem(vapidKeyStore)
              return true
            },
          }
        }
        const registration = {
          pushManager: {
            getSubscription: async () =>
              window.sessionStorage.getItem(subKey) === '1' ? makeSub() : null,
            subscribe: async (opts: { applicationServerKey?: Uint8Array }) => {
              if (!opts.applicationServerKey || opts.applicationServerKey.length !== 65)
                throw new Error('Missing VAPID key')
              window.sessionStorage.setItem(subKey, '1')
              window.sessionStorage.setItem(
                vapidKeyStore,
                JSON.stringify([...opts.applicationServerKey]),
              )
              return makeSub()
            },
          },
          getNotifications: async () => [],
        }
        Object.defineProperty(navigator, 'serviceWorker', {
          configurable: true,
          value: {
            register: async () => registration,
            getRegistration: async () => registration,
            ready: Promise.resolve(registration),
            addEventListener: () => {},
            removeEventListener: () => {},
          },
        })
        if (!('PushManager' in window)) {
          Object.defineProperty(window, 'PushManager', {
            configurable: true,
            value: function () {},
          })
        }
      },
      { endpoint, p256dh: [...uaPublic], auth: [...authSecret] },
    )

    await register(guest, partner, link)
    await guest.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Mobile Team' })).toBeVisible()

    await openAccountPage(guest, 'Settings')
    await guest.getByRole('link', { name: 'Notifications' }).click()
    await guest.getByRole('button', { name: 'Enable browser notifications' }).click()
    await expect(
      guest.getByText('Push notifications are on for this device, even when Tsumiki is closed.'),
    ).toBeVisible()

    // Send a real server-side Web Push test notification.
    await guest.getByRole('button', { name: 'Send test notification' }).click()
    await expect(guest.getByText('Test push notification sent.')).toBeVisible()
    expect(received).toEqual([
      expect.objectContaining({
        encoding: 'aes128gcm',
        authorization: expect.stringMatching(/^vapid t=.+, k=/),
        payload: expect.objectContaining({
          title: 'Tsumiki',
          body: 'Push notifications are working on this device.',
          url: '/settings#notifications',
          tag: 'tsumiki-test',
        }),
      }),
    ])

    // Switch back to Personal workspace and close the tab completely.
    await guest.getByRole('button', { name: 'Switch workspace, Mobile Team' }).click()
    await guest.getByRole('menuitem', { name: /Personal/ }).click()
    await expect(guest.getByRole('button', { name: 'Switch workspace, Personal' })).toBeVisible()
    await guest.close()

    // Owner mentions guest while guest has zero open tabs.
    await openIssueForm(page, 'Ship closed-tab push')
    await page.getByLabel('Description').fill('Please review @' + partner)
    await page.getByRole('button', { name: 'Create issue' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await expect.poll(() => received.length, { timeout: 15_000 }).toBe(2)
    expect(received[1]).toMatchObject({
      encoding: 'aes128gcm',
      authorization: expect.stringMatching(/^vapid t=.+, k=/),
      payload: {
        title: 'WEB-1 · Ship closed-tab push',
        body: expect.stringContaining('mentioned you'),
        url: expect.stringMatching(/^\/issues\?project=.*&issue=.*&workspace=/),
      },
    })

    // Opening the push notification deep link in a new tab switches workspaces automatically.
    const reopened = await guestContext.newPage()
    await reopened.goto(received[1].payload.url)
    await expect(
      reopened.getByRole('button', { name: 'Switch workspace, Mobile Team' }),
    ).toBeVisible()
    await expect(reopened.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Ship closed-tab push',
    )
    await reopened.close()
  } finally {
    await guestContext.close()
    pushServer.closeAllConnections()
    pushServer.close()
  }
})
