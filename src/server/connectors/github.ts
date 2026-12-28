import { z } from 'zod'
import { type Connector, externalItem, type ExternalItem, SyncError } from './interface'
import { upstream } from './http'
import type { categories } from '../../lib/project'

// GitHub's status categories. Issues without a status, or with a category added later,
// fall back to the connector's open and closed mapping.
const statusCategories = new Map<string, (typeof categories)[number]>([
  ['backlog', 'Backlog'],
  ['planned', 'Todo'],
  ['started', 'In Progress'],
  ['completed', 'Done'],
  ['not_planned', 'Cancelled'],
  ['duplicate', 'Cancelled'],
])

const name = z
  .string()
  .regex(/^[\w-]+\/[\w.-]+$/)
  .refine((value) => !['.', '..'].includes(value.split('/')[1]))
const repository = z.object({ id: z.int().positive(), full_name: name })
const issue = z.object({
  id: z.int().positive(),
  number: z.int().positive(),
  title: z.string(),
  body: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  // Issue statuses are a public preview, so a changed shape must not break the sync.
  status: z.object({ name: z.string(), category: z.string() }).nullish().catch(null),
  assignees: z
    .array(z.object({ login: z.string().min(1), email: z.email().nullish() }))
    .default([]),
  milestone: z.object({ due_on: z.iso.datetime({ offset: true }).nullish() }).nullish(),
  labels: z.array(
    z.object({
      name: z.string(),
      color: z
        .string()
        .regex(/^[\da-f]{6}$/i)
        .nullable(),
    }),
  ),
})
const page = z.array(z.union([z.object({ pull_request: z.object({}) }), issue]))
function request(remote: string, path: string, token: string, signal: AbortSignal) {
  if (!name.safeParse(remote).success)
    throw new SyncError('Use a repository name such as owner/repository.')
  return upstream(new URL('https://api.github.com/repos/' + remote + path), {
    signal,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2026-03-10',
      'User-Agent': 'Tsumiki',
    },
  })
}
export const github: Connector = {
  async connect(remote, token, signal) {
    const repo = repository.parse(await (await request(remote, '', token, signal)).json())
    return { name: repo.full_name, id: String(repo.id) }
  },
  async fetch(remote, token, signal) {
    const items: ExternalItem[] = []
    for (let current = 1; ; current++) {
      const response = await request(
        remote.name,
        '/issues?state=all&sort=created&direction=asc&per_page=100&page=' + current,
        token,
        signal,
      )
      const rows = page.parse(await response.json())
      for (const row of rows) {
        if ('pull_request' in row) continue
        const category = row.status && statusCategories.get(row.status.category)
        items.push(
          externalItem.parse({
            externalId: String(row.id),
            number: row.number,
            title: row.title,
            body: row.body ?? '',
            state: row.state,
            status: category ? { name: row.status!.name, category } : undefined,
            dueAt: row.milestone?.due_on ?? null,
            assignees: row.assignees.map((person) => ({
              name: person.login,
              identity: person.login,
              email: person.email ?? undefined,
            })),
            url: 'https://github.com/' + remote.name + '/issues/' + row.number,
            labels: row.labels.map((label) => ({
              name: label.name,
              color: '#' + (label.color ?? '71717a'),
            })),
          }),
        )
      }
      // Construct the next request ourselves so credentials never follow a Link URL.
      if (!response.headers.get('link')?.includes('rel="next"')) return items
    }
  },
}
