import { Unzip, UnzipInflate, zipSync, strToU8, type Zippable } from 'fflate'
import LZString from 'lz-string'
import { imageLimit, imageName, imagePixels } from './files'
import { cleanImage } from './image'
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

// The content of images, by the "file" of their entry.
export type VaultFiles = Map<string, Uint8Array<ArrayBuffer>>
export function packVault(entries: VaultEntry[], images: VaultFiles = new Map()) {
  checkEntries(entries)
  const files: Zippable = Object.create(null)
  for (const entry of entries) {
    const path = entryPath(entry)
    if (entry.kind === 'folder') files[path + '/'] = new Uint8Array()
    else if (entry.kind === 'image') {
      const data = images.get(entry.file)
      if (!data) throw new Error('Missing image ' + path)
      // Image formats are already compressed.
      files[path] = [data, { level: 0 }]
    } else files[path] = strToU8(entry.kind === 'doc' ? entry.body : pluginFile(entry.scene))
  }
  return zipSync(files)
}
// Has to stay below the largest request the server accepts from a member.
const limit = 100 * 1024 * 1024
// Obsidian settings, macOS metadata and other attachments are not part of a project.
const ignored = (path: string) =>
  /^(\.obsidian|\.trash|__MACOSX)\//.test(path) || !/(\/|\.(md|png|jpe?g|webp|gif))$/i.test(path)
function join(chunks: Uint8Array<ArrayBuffer>[]) {
  const data = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    data.set(chunk, at)
    at += chunk.length
  }
  return data
}
export async function unpackVault(bytes: Uint8Array, preview: (scene: string) => Promise<string>) {
  let size = 0,
    count = 0
  let done = 0
  const files: { name: string; data: Uint8Array<ArrayBuffer> }[] = []
  const zip = new Unzip((file) => {
    if (++count > 10000 || size + (file.originalSize ?? 0) > limit)
      throw new Error('Vault exceeds 10,000 entries or 100 MiB.')
    const chunks: Uint8Array<ArrayBuffer>[] = []
    file.ondata = (err, data, final) => {
      if (err) throw err
      size += data.length
      if (size > limit) throw new Error('Vault exceeds 100 MiB.')
      if (final) done++
      if (ignored(file.name)) return
      chunks.push(new Uint8Array(data))
      if (final) files.push({ name: file.name, data: join(chunks) })
    }
    file.start()
  })
  zip.register(UnzipInflate)
  for (let i = 0; i < bytes.length; i += 16384)
    zip.push(bytes.subarray(i, i + 16384), i + 16384 >= bytes.length)
  if (done !== count || !count)
    throw new Error('Choose a complete ZIP archive with Markdown files.')
  const entries: VaultEntry[] = []
  const images: VaultFiles = new Map()
  // Images and folder names that Tsumiki cannot store. The rest of the vault is still useful without them.
  const skipped: string[] = []
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  for (const { name: path, data } of files) {
    const folder = path.endsWith('/')
    const dirs = (folder ? path.slice(0, -1) : path).split('/')
    if (!dirs.every((part) => segment.safeParse(part).success)) {
      if (/\.md$/i.test(path)) throw new Error('Invalid vault path.')
      skipped.push(path)
      continue
    }
    const file = dirs.pop()!
    if (folder) {
      entries.push({ kind: 'folder', dirs, name: file })
      continue
    }
    if (!/\.md$/i.test(file)) {
      const image = data.length > imageLimit ? undefined : cleanImage(data)
      if (
        !image ||
        image.width * image.height > imagePixels ||
        !imageName.safeParse(file).success
      ) {
        skipped.push(path)
        continue
      }
      const key = 'image-' + images.size
      images.set(key, image.data)
      entries.push({ kind: 'image', dirs, name: file, file: key })
      continue
    }
    const body = decoder.decode(data)
    if (/\.excalidraw\.md$/i.test(file) && /^excalidraw-plugin:/m.test(body)) {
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
  if (!entries.some((entry) => entry.kind !== 'image'))
    throw new Error('No Markdown files or folders found.')
  checkEntries(entries)
  return { entries, images, skipped }
}
