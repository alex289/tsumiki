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
export function wikiSpans(body: string, embeds = false) {
  const spans: { from: number; to: number; key: string }[] = []
  if (!body.includes('[[')) return spans
  // The brackets must be ordinary text. The title between them may itself
  // contain Markdown punctuation that splits the parser's text nodes.
  const brackets = new Set<number>()
  function visit(n: MarkdownNode) {
    if (n.type === 'link' || n.type === 'linkReference') return
    if (n.type === 'text' && n.position) {
      const offset = n.position.start.offset ?? 0
      for (const token of body.slice(offset, n.position.end.offset).matchAll(/\[\[|\]\]/g))
        brackets.add(offset + token.index)
    } else if ('children' in n) n.children.forEach(visit)
  }
  visit(parseMarkdown(body))
  for (const match of body.matchAll(
    embeds ? /(?<![\\])!\[\[([^\]\r\n[]+\.excalidraw)\]\]/gi : /(?<![!\\])\[\[([^\]\r\n[]+)\]\]/g,
  )) {
    const from = match.index
    const to = from + match[0].length
    const key = titleKey(match[1])
    if (key && brackets.has(embeds ? from + 1 : from) && brackets.has(to - 2))
      spans.push({ from, to, key })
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
