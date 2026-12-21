import { createContext, useContext } from 'react'
import type { Components } from 'react-markdown'
import { Sketch } from './sketches'
import { Diagram } from './diagram'
import { Link } from '@tanstack/react-router'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { lookup, replaceWiki, type WikiTarget } from '../lib/wiki'
import { FileText } from 'lucide-react'

function WikiChip({ target }: { target: WikiTarget }) {
  const style =
    'inline-flex max-w-full items-baseline gap-1.5 rounded-md bg-muted px-1.5 text-[0.92em] hover:bg-accent'
  return target.kind === 'doc' ? (
    <Link className={style} to="/docs" search={{ project: target.projectId, doc: target.id }}>
      <FileText size={13} className="self-center" />
      {target.title}
    </Link>
  ) : (
    <Link className={style} to="/issues" search={{ project: target.projectId, issue: target.id }}>
      <span
        className="size-2 shrink-0 rounded-full self-center"
        style={{ background: target.color }}
      />
      <span className="font-mono text-xs">{target.key}</span>
      <span className="truncate">{target.title}</span>
      <span className="text-xs text-subtle">{target.status}</span>
    </Link>
  )
}

const Links = createContext<{ sketches: string[]; chips: WikiTarget[] }>({
  sketches: [],
  chips: [],
})
const components: Components = {
  pre({ node, children }) {
    const code = node?.children[0]
    const value = code?.type === 'element' ? code.children[0] : undefined
    if (
      code?.type === 'element' &&
      code.tagName === 'code' &&
      Array.isArray(code.properties.className) &&
      code.properties.className.includes('language-mermaid') &&
      value?.type === 'text'
    )
      return <Diagram key={value.value} source={value.value} />
    return <pre>{children}</pre>
  },
  a({ href, children, title }) {
    const { sketches, chips } = useContext(Links)
    const sketch = href?.match(/^#tsumiki-sketch-(\d+)$/)
    if (sketch && children === 'sketch' && sketches[Number(sketch[1])])
      return <Sketch embed name={sketches[Number(sketch[1])]} />
    const match = href?.match(/^#tsumiki-wiki-(\d+)$/)
    const target = match && chips[Number(match[1])]
    if (target && children === 'wiki') return <WikiChip target={target} />
    return href ? (
      <a href={href} title={title}>
        {children}
      </a>
    ) : (
      <>{children}</>
    )
  },
}
export function MarkdownText({
  children,
  targets = [],
}: {
  children: string
  targets?: WikiTarget[]
}) {
  const byName = lookup(targets)
  const chips: WikiTarget[] = []
  const sketches: string[] = []
  const embedded = replaceWiki(
    children,
    (key) => '[sketch](#tsumiki-sketch-' + (sketches.push(key) - 1) + ')',
    true,
  )
  const text = replaceWiki(embedded, (key) => {
    const target = byName.get(key)
    if (target) return '[wiki](#tsumiki-wiki-' + (chips.push(target) - 1) + ')'
  })
  return (
    <Links value={{ sketches, chips }}>
      <div className="markdown">
        <Markdown
          skipHtml
          remarkPlugins={[remarkGfm]}
          disallowedElements={['img']}
          components={components}
        >
          {text}
        </Markdown>
      </div>
    </Links>
  )
}
