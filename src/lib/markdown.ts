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
