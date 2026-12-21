import { afterEach, expect, test, vi } from 'vitest'
import { github } from './github'
import { SyncError } from './interface'

const signal = AbortSignal.timeout(10000)
const remote = { name: 'org/repo', id: '23' }
const sample = {
  id: 1234,
  number: 8,
  state: 'closed',
  body: null,
  title: 'Fix navigation',
  labels: [{ name: 'UI', color: 'ff00aa' }],
}
afterEach(() => vi.unstubAllGlobals())
test('GitHub uses stable IDs, excludes pull requests and reads every issue page', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: 23, full_name: remote.name }))
    .mockResolvedValueOnce(
      Response.json([{ ...sample, pull_request: {} }, sample], {
        headers: { Link: '<https://elsewhere.example>; rel="next"' },
      }),
    )
    .mockResolvedValueOnce(Response.json([{ ...sample, id: 34, number: 9, state: 'open' }]))
  vi.stubGlobal('fetch', fetch)
  expect(await github.connect(remote.name, 'test', signal)).toEqual(remote)
  const items = await github.fetch(remote, 'test', signal)
  expect(items).toMatchObject([
    {
      externalId: '1234',
      state: 'closed',
      url: 'https://github.com/org/repo/issues/8',
      body: '',
      labels: [{ name: 'UI', color: '#ff00aa' }],
    },
    { externalId: '34', state: 'open' },
  ])
  expect(fetch.mock.calls[2][0].searchParams.get('page')).toBe('2')
  for (const [url, options] of fetch.mock.calls) {
    expect(url.origin).toBe('https://api.github.com')
    expect(options).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer test' } })
  }
})
test('invalid repository paths and failed pages never return a partial snapshot or a provider error body', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([sample], { headers: { Link: '<...>; rel="next"' } }))
    .mockResolvedValueOnce(new Response('secret', { status: 403 }))
  vi.stubGlobal('fetch', fetch)
  await expect(github.connect('org/..', 'test', signal)).rejects.toThrow(SyncError)
  expect(fetch).not.toHaveBeenCalled()
  await expect(github.fetch(remote, 'test', signal)).rejects.toThrow(/^Access denied/)
})
