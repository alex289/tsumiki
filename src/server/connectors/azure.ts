import { setImmediate } from 'node:timers/promises'
import { withBudget } from '../budget'
import TurndownService from 'turndown'
import { z } from 'zod'
import { type Connector, type ExternalItem, externalItem, SyncError } from './interface'
import { upstream } from './http'

const markdown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' })
markdown.remove(['script', 'style', 'iframe', 'object', 'embed'])
const projectName = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^/\\?#%]+$/)
  .refine((name) => name !== '.' && name !== '..')
const project = z.object({ id: z.uuid(), name: projectName })
const location = z.tuple([z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*$/), projectName])
function path(value: string) {
  const result = location.safeParse(value.split('/'))
  if (!result.success)
    throw new SyncError('Use an Azure DevOps Services path such as organization/project.')
  const [org, name] = result.data
  const base = 'https://dev.azure.com/' + org
  const encoded = encodeURIComponent(name)
  return { org, base, encoded, root: base + '/' + encoded }
}
const itemId = z.object({ id: z.int().positive() })
const list = z.object({ workItems: z.array(itemId) })
const assigned = z.union([
  z.string(),
  z.object({
    displayName: z.string(),
    uniqueName: z.string().optional(),
    id: z.string().optional(),
  }),
])
const workItem = itemId.extend({
  fields: z.object({
    'System.TeamProject': z.string(),
    'System.Title': z.string(),
    'System.State': z.string(),
    'System.Description': z.string().nullish(),
    'System.Tags': z.string().nullish(),
    'System.AssignedTo': assigned.nullish(),
    'Microsoft.VSTS.Scheduling.DueDate': z.iso.datetime({ offset: true }).nullish(),
  }),
  multilineFieldsFormat: z.record(z.string(), z.string()).optional(),
})
const batch = z.object({ value: z.array(workItem) })
async function request(url: string, token: string, signal: AbortSignal, body?: object) {
  const response = await upstream(
    new URL(url + '?api-version=7.1' + (url.endsWith('/wiql') ? '&$top=200' : '')),
    {
      signal,
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Basic ' + Buffer.from(':' + token).toString('base64'),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  )
  return response.json()
}
// Hostile or broken HTML can take very long to convert. Its bare text is still worth importing.
function toMarkdown(html: string, limit: number) {
  return withBudget(() => markdown.turndown(html), limit) ?? html.replace(/<[^<>]*>/g, '')
}
function convert(
  root: string,
  { id, fields, multilineFieldsFormat }: z.infer<typeof workItem>,
  limit: number,
  handedOver: boolean,
) {
  const person = fields['System.AssignedTo']
  const identity =
    typeof person === 'string' ? person : (person?.uniqueName ?? person?.id ?? person?.displayName)
  const name = typeof person === 'string' ? person : person?.displayName
  const description = fields['System.Description'] ?? ''
  const tags = (fields['System.Tags'] ?? '')
    .split(';')
    .map((tag) => tag.trim())
    .filter(Boolean)
  return externalItem.parse({
    externalId: String(id),
    number: id,
    url: root + '/_workitems/edit/' + id,
    title: fields['System.Title'],
    state: fields['System.State'],
    body:
      multilineFieldsFormat?.['System.Description']?.toLowerCase() === 'markdown'
        ? description
        : toMarkdown(description, limit),
    labels: tags.map((name) => ({ name, color: '#71717a' })),
    assignees:
      identity && name ? [{ identity, name, email: z.email().safeParse(identity).data }] : [],
    dueAt: fields['Microsoft.VSTS.Scheduling.DueDate'] ?? null,
    handedOver,
  })
}
export const azure: Connector = {
  async connect(remote, token, signal) {
    const { org, base, encoded } = path(remote)
    const target = project.parse(await request(base + '/_apis/projects/' + encoded, token, signal))
    return { id: target.id.toLowerCase(), name: org + '/' + target.name }
  },
  async fetch(remote, token, signal, mine) {
    const { root } = path(remote.name)
    const api = root + '/_apis/wit/'
    const items: ExternalItem[] = []
    let slow = 0
    // WIQL has a result limit. Page by the immutable numeric ID and verify every batch
    // before reporting a complete snapshot, including previously imported closed items.
    async function load(filter: string, handedOver = false) {
      let cursor = 0
      while (true) {
        const query =
          'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Id] > ' +
          cursor +
          filter +
          ' ORDER BY [System.Id] ASC'
        const { workItems } = list.parse(await request(api + 'wiql', token, signal, { query }))
        if (!workItems.length) break
        const ids = workItems.map((item) => item.id)
        for (const id of ids) {
          if (id <= cursor) throw new SyncError('Unexpected Azure work item order. Retry the sync.')
          cursor = id
        }
        const expected = new Set(ids)
        const rows = batch.parse(
          await request(api + 'workitemsbatch', token, signal, { ids, errorPolicy: 'Fail' }),
        )
        for (const row of rows.value) {
          if (
            !expected.delete(row.id) ||
            row.fields['System.TeamProject'].toLowerCase() !==
              remote.name.split('/')[1].toLowerCase()
          )
            throw new SyncError('Azure returned a different set of work items. Retry the sync.')
          const started = Date.now()
          items.push(convert(root, row, slow > 5000 ? 50 : 250, handedOver))
          const elapsed = Date.now() - started
          if (elapsed > 20) {
            // Give other requests a turn, and spend less on a source full of such descriptions.
            slow += elapsed
            await setImmediate()
            signal.throwIfAborted()
          }
        }
        if (expected.size) throw new SyncError('Incomplete Azure response. Retry the sync.')
        if (ids.length < 200) break
      }
    }
    if (!mine) {
      await load('')
      return items
    }
    await load(' AND [System.AssignedTo] = @Me')
    // Ask for the remaining imported items in groups, because the length of a query is limited.
    const loaded = new Set(items.map((item) => item.externalId))
    const rest = mine.known.filter((id) => !loaded.has(id))
    for (let i = 0; i < rest.length; i += 200)
      await load(' AND [System.Id] IN (' + rest.slice(i, i + 200).join(', ') + ')', true)
    return items
  },
}
