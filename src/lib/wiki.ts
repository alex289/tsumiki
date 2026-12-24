import { proseBrackets } from './prose'
import { titleKey } from './docs'

export type WikiTarget = { id: string; projectId: string; title: string } & (
  | { kind: 'doc' }
  | { kind: 'issue'; key: string; status: string; color: string }
)
export function targetKey(t: WikiTarget) {
  return t.kind === 'doc' ? t.title : t.key
}
export function lookup(targets: WikiTarget[]) {
  const byName = new Map<string, WikiTarget>()
  for (const target of targets) {
    const key = titleKey(targetKey(target))
    if (target.kind === 'issue' || !byName.has(key)) byName.set(key, target)
  }
  return byName
}

// Checked separately from the brackets. One expression for both needs quadratic time on long texts
// that never close the brackets.
const embedded = /^[^|]+\.(?:png|jpe?g|webp|gif)(?:\||$)|\.excalidraw$/i
// Read source spans so a rename can preserve every byte outside the links.
export function wikiSpans(body: string, embeds = false) {
  const spans: { from: number; to: number; key: string }[] = []
  if (!body.includes('[[')) return spans
  // The brackets must be ordinary text. The title between them may itself contain Markdown.
  const plain = proseBrackets(body)
  for (const match of body.matchAll(
    embeds ? /(?<!\\)!\[\[([^\]\r\n[]+)\]\]/g : /(?<![!\\])\[\[([^\]\r\n[]+)\]\]/g,
  )) {
    if (embeds && !embedded.test(match[1])) continue
    const from = match.index
    const to = from + match[0].length
    const key = titleKey(match[1])
    const at = [embeds ? from + 1 : from, to - 2]
    if (key && at.every((i) => plain[i] && plain[i + 1])) spans.push({ from, to, key })
  }
  return spans
}
export function replaceWiki(
  body: string,
  replace: (key: string) => string | undefined,
  embeds = false,
) {
  let out = '',
    cursor = 0
  for (const { from, to, key } of wikiSpans(body, embeds)) {
    const replacement = replace(key)
    if (replacement !== undefined) {
      out += body.slice(cursor, from) + replacement
      cursor = to
    }
  }
  return out + body.slice(cursor)
}
