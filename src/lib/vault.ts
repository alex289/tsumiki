import { z } from 'zod'
import { drawing, sketchName } from './sketch'
import { id } from './project'
import { imageName } from './files'
import { titleKey } from './docs'

export const segment = z
  .string()
  .min(1)
  .refine(
    (part) => part === part.trim() && !['.', '..'].includes(part) && !/[\r\n\0/\\[\]:]/.test(part),
  )
const dirs = z.array(segment).max(64)
export const vaultEntry = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('doc'), dirs, name: segment, body: z.string() }),
  z.strictObject({ kind: z.literal('folder'), dirs, name: segment }),
  z.strictObject({
    kind: z.literal('sketch'),
    dirs,
    name: sketchName.pipe(segment),
    ...drawing.shape,
  }),
  z.strictObject({
    kind: z.literal('image'),
    dirs,
    name: imageName.pipe(segment),
    // Finds the content: a file ID in an export, a name chosen by the sender in an import.
    file: z.string().min(1).max(128),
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
  const file = entry.name + (entry.kind === 'doc' || entry.kind === 'sketch' ? '.md' : '')
  return [...entry.dirs, file].join('/')
}
// Folder paths are compared as text, so their combined length decides how much memory that takes.
const maxPaths = 50_000_000
export function checkEntries(entries: VaultEntry[]) {
  let size = 0
  for (const { dirs } of entries) {
    let length = 0
    for (const dir of dirs) size += length += dir.length + 1
    if (size > maxPaths)
      throw new Error('Folder names in this vault are too long or nested too deeply.')
  }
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
    // An image can share its name with a doc. A colon is not allowed in names.
    const title = (entry.kind === 'image' ? 'image:' : '') + titleKey(entry.name)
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
