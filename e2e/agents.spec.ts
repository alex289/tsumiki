import { test, expect } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { z } from 'zod'
import { register } from './passkey'
import { choose } from './select'

test('OAuth consent lets an agent move an issue with visible attribution', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(60000)
  await register(page, crypto.randomUUID() + '@example.org')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Website')
  await page.getByLabel('Project key').fill('web')
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('region', { name: 'Todo' })).toBeVisible()
  const resource = baseURL + '/mcp'
  const redirect_uri = 'http://127.0.0.1:49173/callback'
  const metadata = await (
    await request.get('/.well-known/oauth-authorization-server/api/auth')
  ).json()
  const registration = await request.post(metadata.registration_endpoint, {
    data: {
      client_name: 'Build agent',
      redirect_uris: [redirect_uri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
    },
  })
  expect(registration.ok()).toBe(true)
  const { client_id } = await registration.json()
  const code_verifier = randomBytes(48).toString('base64url')
  const params = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri,
    resource,
    scope: 'read write',
    state: 'test-state',
    code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })
  await page.route(redirect_uri + '*', (route) => route.fulfill({ body: 'Connected' }))
  await page.goto(metadata.authorization_endpoint + '?' + params)
  await expect(page.getByText('Build agent', { exact: true })).toBeVisible()
  await choose(page, page.getByRole('combobox', { name: 'Project access' }), 'Website')
  await page.getByRole('button', { name: 'Allow access' }).click()
  await page.waitForURL(redirect_uri + '*')
  const code = new URL(page.url()).searchParams.get('code')!
  const token = await request.post(metadata.token_endpoint, {
    form: {
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id,
      redirect_uri,
      resource,
    },
  })
  expect(token.ok()).toBe(true)
  const { access_token } = await token.json()
  const client = new Client({ name: 'Build agent', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { authorization: 'Bearer ' + access_token } },
    }),
  )
  try {
    const result = await client.callTool({ name: 'list_projects', arguments: {} })
    const text = z.array(z.object({ text: z.string() })).parse(result.content)[0].text
    const [{ id: projectId, statuses }] = JSON.parse(text)
    const review = statuses.find((s: { name: string }) => s.name === 'Review').id
    expect(
      (await client.callTool({ name: 'create_issue', arguments: { projectId, title: 'Ship' } }))
        .isError,
    ).toBeFalsy()
    expect(
      (
        await client.callTool({
          name: 'update_issue',
          arguments: { issueId: 'WEB-1', statusId: review },
        })
      ).isError,
    ).toBeFalsy()
  } finally {
    await client.close()
  }
  await page.goto('/board')
  await page.getByRole('region', { name: 'Review' }).getByRole('button', { name: /WEB-1/ }).click()
  const move = page.locator('div', {
    hasText: /^Tester via Build agentMCPmoved from Todo to Review/,
  })
  await expect(page.getByText('moved from Todo to Review')).toBeVisible()
  await expect(page.getByText('Tester via Build agent', { exact: true })).toHaveCount(2)
  await expect(move.getByText('MCP', { exact: true })).toBeVisible()
})
