import TurndownService from 'turndown'
import { afterEach, test, expect, vi } from 'vitest'
import { azure } from './azure'
import { SyncError } from './interface'
const remote = { name: 'org/Web App', id: '8847d451-4ed8-4430-b031-6cb3a02c27a2' }
const signal = AbortSignal.timeout(60000)
const fields = {
  'System.TeamProject': 'Web App',
  'System.Title': 'Write guide',
  'System.State': 'Active',
  'System.Tags': 'design; manual',
  'System.Description': '<h2>Guide</h2><p>Some <strong>text</strong></p><script>hidden</script>',
  'System.AssignedTo': { uniqueName: 'dev@example.com', displayName: 'Developer' },
  'Microsoft.VSTS.Scheduling.DueDate': '2027-02-01T00:00:00Z',
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
test('Services uses project WIQL, encodes the project path and reads complete batches of at most 200', async () => {
  const workItems = Array.from({ length: 200 }, (_, i) => ({ id: i + 1 }))
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: remote.id, name: 'Web App' }))
    .mockResolvedValueOnce(Response.json({ workItems }))
    .mockResolvedValueOnce(Response.json({ value: workItems.map(({ id }) => ({ id, fields })) }))
    .mockResolvedValueOnce(Response.json({ workItems: [{ id: 234 }] }))
    .mockResolvedValueOnce(
      Response.json({
        value: [
          {
            id: 234,
            fields: { ...fields, 'System.Description': '*MD*' },
            multilineFieldsFormat: { 'System.Description': 'Markdown' },
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', fetch)
  expect(await azure.connect(remote.name, 'pat', signal)).toEqual(remote)
  const items = await azure.fetch(remote, 'pat', signal)
  expect(items).toHaveLength(201)
  expect(items[0]).toMatchObject({
    externalId: '1',
    url: 'https://dev.azure.com/org/Web%20App/_workitems/edit/1',
    body: '## Guide\n\nSome **text**',
    state: 'Active',
    labels: [{ name: 'design' }, { name: 'manual' }],
    assignees: [{ email: 'dev@example.com', name: 'Developer' }],
    dueAt: '2027-02-01T00:00:00Z',
  })
  expect(items[200].body).toBe('*MD*')
  expect(fetch.mock.calls[0][0].pathname).toBe('/org/_apis/projects/Web%20App')
  expect(fetch.mock.calls[1][0].searchParams.get('$top')).toBe('200')
  expect(JSON.parse(fetch.mock.calls[2][1].body).ids).toHaveLength(200)
  expect(JSON.parse(fetch.mock.calls[3][1].body).query).toContain('[System.Id] > 200')
  for (const [url, init] of fetch.mock.calls) {
    expect(url.origin).toBe('https://dev.azure.com')
    expect(init).toMatchObject({
      redirect: 'error',
      headers: { Authorization: 'Basic ' + Buffer.from(':pat').toString('base64') },
    })
  }
})
test('invalid paths, partial batches and items moved outside the project fail closed', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  for (const path of ['org/..', 'org/%2e%2e', 'https://server.example/repo', 'org/repo#x'])
    await expect(azure.connect(path, 'pat', signal)).rejects.toThrow(SyncError)
  expect(fetch).not.toHaveBeenCalled()
  for (const value of [[], [{ id: 1, fields: { ...fields, 'System.TeamProject': 'Elsewhere' } }]]) {
    fetch
      .mockResolvedValueOnce(Response.json({ workItems: [{ id: 1 }] }))
      .mockResolvedValueOnce(Response.json({ value }))
    await expect(azure.fetch(remote, 'pat', signal)).rejects.toThrow(SyncError)
  }
})

test('only my items asks for the token owner and follows known items in groups', async () => {
  const known = Array.from({ length: 202 }, (_, i) => String(i + 1))
  const queries: string[] = []
  vi.stubGlobal('fetch', async (url: URL, init: { body: string }) => {
    const body = JSON.parse(init.body)
    if (url.pathname.endsWith('/workitemsbatch'))
      return Response.json({ value: body.ids.map((id: number) => ({ id, fields })) })
    queries.push(body.query)
    if (body.query.includes('@Me')) return Response.json({ workItems: [{ id: 1 }, { id: 300 }] })
    // Item 2 was deleted at the source.
    return Response.json({ workItems: [{ id: body.query.includes('(2, ') ? 3 : 202 }] })
  })
  const items = await azure.fetch(remote, 'pat', signal, { known })
  expect(items.map((item) => item.externalId)).toEqual(['1', '300', '3', '202'])
  expect(items.map((item) => item.handedOver)).toEqual([false, false, true, true])
  expect(queries).toHaveLength(3)
  expect(queries[0]).toContain('[System.TeamProject] = @project')
  expect(queries[0]).toContain('AND [System.AssignedTo] = @Me ORDER BY')
  expect(queries[1]).toMatch(/\[System\.Id\] IN \(2, 3, .*, 201\) ORDER BY/)
  expect(queries[2]).toContain('[System.Id] IN (202) ORDER BY')
})

test('descriptions that are slow to convert keep their text and leave time for other work', async () => {
  const workItems = [{ id: 1 }, { id: 2 }, { id: 3 }]
  const description = 'Visible' + '<div>'.repeat(5000) + 'Text'
  vi.spyOn(TurndownService.prototype, 'turndown').mockImplementation(() => {
    for (;;) {
      // Exceed the per-item conversion budget deterministically regardless of CPU speed.
    }
  })
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ workItems }))
      .mockResolvedValueOnce(
        Response.json({
          value: workItems.map(({ id }) => ({
            id,
            fields: { ...fields, 'System.Description': description },
          })),
        }),
      ),
  )
  let last = Date.now()
  let longest = 0
  const timer = setInterval(() => {
    longest = Math.max(longest, Date.now() - last)
    last = Date.now()
  }, 1)
  const items = await azure.fetch(remote, 'pat', signal)
  clearInterval(timer)
  expect(items.map((item) => item.body)).toEqual(Array(3).fill('VisibleText'))
  expect(longest).toBeLessThan(700)
})
