import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { toString } from 'mdast-util-to-string'

const parser = unified().use(remarkParse).use(remarkGfm)
export function parseMarkdown(body: string) {
  return parser.parse(body)
}
type Root = ReturnType<typeof parseMarkdown>
export type MarkdownNode = Root | Root['children'][number]
export function outline(body: string) {
  const headings: { title: string; depth: number; offset: number }[] = []
  function visit(node: MarkdownNode) {
    if (node.type === 'heading')
      headings.push({
        title: toString(node),
        depth: node.depth,
        offset: node.position?.start.offset ?? 0,
      })
    else if ('children' in node) node.children.forEach(visit)
  }
  visit(parseMarkdown(body))
  return headings
}

const taskPrefix = /^([-*+]|\d+[.)])(?:[ \t]|\r?\n[ \t>]*)*\[([ \txX])\]/

export function toggleTask(body: string, index: number): string | null {
  if (!Number.isInteger(index) || index < 0) return null
  const tasks: Extract<MarkdownNode, { type: 'listItem' }>[] = []
  function visit(node: MarkdownNode) {
    if (node.type === 'listItem' && typeof node.checked === 'boolean') tasks.push(node)
    if ('children' in node) node.children.forEach(visit)
  }
  visit(parseMarkdown(body))
  const item = tasks[index]
  const start = item?.position?.start.offset
  const end = item?.position?.end.offset
  if (!item || start === undefined || end === undefined) return null
  const match = taskPrefix.exec(body.slice(start, end))
  if (!match) return null
  const offset = start + match[0].length - 2
  const next = item.checked ? ' ' : 'x'
  return body.slice(0, offset) + next + body.slice(offset + 1)
}
