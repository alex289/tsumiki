// Loaded only by the Playwright dev server. No test credentials leave the process.
const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname === 'api.github.com') {
    if (init?.headers?.Authorization !== 'Bearer fixture-pat')
      return new Response(null, { status: 401 })
    if (url.pathname === '/repos/fixture/web')
      return Response.json({ id: 42, full_name: 'fixture/web' })
    if (url.pathname === '/repos/fixture/web/issues')
      return Response.json([
        {
          id: 52,
          number: 8,
          title: 'Imported issue',
          state: 'open',
          body: 'Read only',
          labels: [{ name: 'Upstream', color: '777777' }],
          assignees: [{ login: 'contributor' }],
          milestone: { due_on: '2029-01-03T08:00:00Z' },
        },
      ])
    return new Response(null, { status: 404 })
  }
  if (url.hostname === 'dev.azure.com') {
    if (init?.headers?.Authorization !== 'Basic ' + Buffer.from(':fixture-pat').toString('base64'))
      return new Response(null, { status: 401 })
    if (url.pathname === '/fixture/_apis/projects/web')
      return Response.json({ id: '8847d451-4ed8-4430-b031-6cb3a02c27a2', name: 'web' })
    if (url.pathname === '/fixture/web/_apis/wit/wiql')
      return Response.json({ workItems: [{ id: 15 }] })
    if (url.pathname === '/fixture/web/_apis/wit/workitemsbatch')
      return Response.json({
        value: [
          {
            id: 15,
            fields: {
              'System.TeamProject': 'web',
              'System.Title': 'Write guide',
              'System.State': 'In review',
              'System.Description': '<p>Ready to <b>ship</b></p>',
              'Microsoft.VSTS.Scheduling.DueDate': '2029-01-03T08:00:00Z',
            },
          },
        ],
      })
    return new Response(null, { status: 404 })
  }
  return original(input, init)
}
