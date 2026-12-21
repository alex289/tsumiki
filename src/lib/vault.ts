import { z } from 'zod'
import { drawing, sketchName } from './sketch'
import { id } from './project'
import { titleKey } from './docs'

export const segment = z
  .string()
  .min(1)
  .refine(
    (part) => part === part.trim() && !['.', '..'].includes(part) && !/[\r\n\0/\\[\]:]/.test(part),
  )
const dirs = z.array(segment)
export const vaultEntry = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('doc'), dirs, name: segment, body: z.string() }),
  z.strictObject({ kind: z.literal('folder'), dirs, name: segment }),
  z.strictObject({
    kind: z.literal('sketch'),
    dirs,
    name: sketchName.pipe(segment),
    ...drawing.shape,
  }),
])
export type VaultEntry = z.infer<typeof vaultEntry>
export const vaultRequest = z.strictObject({
  workspaceId: id,
  projectId: id,
  entries: z.array(vaultEntry).max(10000).optional(),
})
export type VaultRequest = z.infer<typeof vaultRequest>
export function entryPath(entry: VaultEntry) {
  const file = entry.name + (entry.kind === 'folder' ? '' : '.md')
  return [...entry.dirs, file].join('/')
}
export function checkEntries(entries: VaultEntry[]) {
  const paths = new Set<string>()
  const titles = new Set<string>()
  const parents = new Set(
    entries.flatMap((item) =>
      item.dirs.map((_, n) => titleKey(item.dirs.slice(0, n + 1).join('/'))),
    ),
  )
  for (const entry of entries) {
    const path = entryPath(entry)
    const key = titleKey(path)
    const title = titleKey(entry.name)
    if (paths.has(key) || (entry.kind !== 'folder' && titles.has(title)))
      throw new Error('Vault conflict at ' + path)
    paths.add(key)
    if (entry.kind !== 'folder') titles.add(title)
  }
  for (const entry of entries) {
    if (entry.kind === 'folder') continue
    if (parents.has(titleKey(entryPath(entry))))
      throw new Error('File conflicts with a folder at ' + entryPath(entry))
  }
}
