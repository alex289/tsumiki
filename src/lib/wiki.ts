import { parseMarkdown, type MarkdownNode } from './markdown'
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

// Read source spans so a rename can preserve every byte outside the links.
export function wikiSpans(body: string) {
  const spans: { from: number; to: number; key: string }[] = []
  if (!body.includes('[[')) return spans
  function visit(n: MarkdownNode) {
    if (n.type === 'link' || n.type === 'linkReference') return
    if (n.type === 'text' && n.position) {
      const { start, end } = n.position
      const offset = start.offset ?? 0
      const raw = body.slice(offset, end.offset)
      for (const m of raw.matchAll(/(?<![!\\])\[\[([^\]\r\n[]+)\]\]/g)) {
        const key = titleKey(m[1])
        if (key) spans.push({ from: offset + m.index, to: offset + m.index + m[0].length, key })
      }
    } else if ('children' in n) n.children.forEach(visit)
  }
  visit(parseMarkdown(body))
  return spans
}
export function replaceWiki(body: string, replace: (key: string) => string | undefined) {
  let out = '',
    cursor = 0
  for (const { from, to, key } of wikiSpans(body)) {
    const replacement = replace(key)
    if (replacement !== undefined) {
      out += body.slice(cursor, from) + replacement
      cursor = to
    }
  }
  return out + body.slice(cursor)
}
