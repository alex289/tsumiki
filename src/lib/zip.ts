import { Unzip, UnzipInflate, zipSync, strToU8 } from 'fflate'
import LZString from 'lz-string'
import { sceneSchema } from './sketch'
import { entryPath, segment, checkEntries, vaultEntry, type VaultEntry } from './vault'

const fence = String.fromCharCode(96).repeat(3)
function pluginFile(scene: string) {
  const parsed = sceneSchema.parse(JSON.parse(scene))
  const text = parsed.elements
    .filter((e) => e.type === 'text' && typeof e.text === 'string')
    .map((e) => String(e.text) + ' ^' + e.id)
    .join('\n\n')
  return [
    '---',
    'excalidraw-plugin: parsed',
    'tags: [excalidraw]',
    '---',
    '',
    '# Excalidraw Data',
    '## Text Elements',
    text,
    '',
    '%%',
    '## Drawing',
    fence + 'json',
    JSON.stringify(parsed),
    fence,
    '%%',
    '',
  ].join('\n')
}

export function packVault(entries: VaultEntry[]) {
  checkEntries(entries)
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const entry of entries) {
    const path = entryPath(entry)
    if (entry.kind === 'folder') files[path + '/'] = new Uint8Array()
    else files[path] = strToU8(entry.kind === 'doc' ? entry.body : pluginFile(entry.scene))
  }
  return zipSync(files)
}
const limit = 50 * 1024 * 1024
// Obsidian settings, macOS metadata and attachments are not part of a project.
const skipped = (path: string) =>
  /^(\.obsidian|\.trash|__MACOSX)\//.test(path) || !/(\/|\.md)$/i.test(path)
export async function unpackVault(bytes: Uint8Array, preview: (scene: string) => Promise<string>) {
  let size = 0,
    count = 0
  let done = 0
  const files: { name: string; body: string }[] = []
  const zip = new Unzip((file) => {
    if (++count > 10000 || size + (file.originalSize ?? 0) > limit)
      throw new Error('Vault exceeds 10,000 entries or 50 MiB.')
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    let body = ''
    file.ondata = (err, data, final) => {
      if (err) throw err
      size += data.length
      if (size > limit) throw new Error('Vault exceeds 50 MiB.')
      if (final) done++
      if (skipped(file.name)) return
      body += decoder.decode(data, { stream: !final })
      if (final) files.push({ name: file.name, body })
    }
    file.start()
  })
  zip.register(UnzipInflate)
  for (let i = 0; i < bytes.length; i += 16384)
    zip.push(bytes.subarray(i, i + 16384), i + 16384 >= bytes.length)
  if (done !== count || !count)
    throw new Error('Choose a complete ZIP archive with Markdown files.')
  const entries: VaultEntry[] = []
  for (const { name: path, body } of files) {
    const folder = path.endsWith('/')
    const dirs = (folder ? path.slice(0, -1) : path).split('/')
    if (!dirs.every((part) => segment.safeParse(part).success))
      throw new Error('Invalid vault path.')
    const file = dirs.pop()!
    if (folder) entries.push({ kind: 'folder', dirs, name: file })
    else if (/\.excalidraw\.md$/i.test(file) && /^excalidraw-plugin:/m.test(body)) {
      const payload = body.match(/^\x60{3}(compressed-json|json)\s*\r?\n([\s\S]*?)^\x60{3}/m)
      if (!payload) throw new Error('Invalid sketch in ' + path)
      const raw =
        payload[1] === 'json'
          ? payload[2]
          : LZString.decompressFromBase64(payload[2].replace(/\s/g, ''))
      const scene = JSON.stringify(sceneSchema.parse(JSON.parse(raw)))
      entries.push(
        vaultEntry.parse({
          kind: 'sketch',
          name: file.slice(0, -3),
          dirs,
          scene,
          svg: await preview(scene),
        }),
      )
    } else entries.push(vaultEntry.parse({ kind: 'doc', dirs, name: file.slice(0, -3), body }))
  }
  if (!entries.length) throw new Error('No Markdown files or folders found.')
  checkEntries(entries)
  return entries
}
