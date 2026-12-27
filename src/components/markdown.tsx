import { createContext, memo, useContext, useMemo, useState } from 'react'
import type { Components } from 'react-markdown'
import { Sketch, SketchOpen } from './sketches'
import { Diagram } from './diagram'
import { IssueLink } from './issue-link'
import { Link } from '@tanstack/react-router'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { lookup, replaceWiki, type WikiTarget } from '../lib/wiki'
import { useSafeMarkdown } from './safe-markdown'
import { FileText } from 'lucide-react'
import { useProject } from './projects'
import { fileUrl } from '../lib/files'
import { cn } from '../lib/utils'

function WikiChip({ target }: { target: WikiTarget }) {
  const style =
    'inline-flex max-w-full items-baseline gap-1.5 rounded-md bg-muted px-1.5 text-[0.92em] hover:bg-accent'
  return target.kind === 'doc' ? (
    <Link className={style} to="/docs" search={{ project: target.projectId, doc: target.id }}>
      <FileText size={13} className="self-center" />
      {target.title}
    </Link>
  ) : (
    <IssueLink className={style} projectId={target.projectId} issueId={target.id}>
      <span
        className="size-2 shrink-0 rounded-full self-center"
        style={{ background: target.color }}
      />
      <span className="font-mono text-xs">{target.key}</span>
      <span className="truncate">{target.title}</span>
      <span className="text-xs text-subtle">{target.status}</span>
    </IssueLink>
  )
}

// Obsidian writes an optional folder before the name and an optional width after it.
function Image({ embed }: { embed: string }) {
  const { view } = useProject()
  const [path, size] = embed.split('|')
  const name = path.slice(path.lastIndexOf('/') + 1)
  const image = view?.images.find((i) => i.nameKey === name)
  if (!image) return <span className="text-subtle">Missing image · {name}</span>
  const width = /^\d{1,4}$/.test(size?.trim() ?? '') ? Number(size) : undefined
  return (
    <a
      href={fileUrl(image.id)}
      target="_blank"
      rel="noreferrer"
      className="inline-block max-w-full align-top"
    >
      <img
        src={fileUrl(image.id)}
        alt={name}
        loading="lazy"
        style={{ width }}
        className={cn('max-w-full rounded-lg border object-contain', !width && 'max-h-[32rem]')}
      />
    </a>
  )
}

type HastNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function rehypeTaskIndex() {
  return (tree: HastNode) => {
    let index = 0
    function visit(node: HastNode) {
      if (
        node.type === 'element' &&
        node.tagName === 'input' &&
        node.properties?.type === 'checkbox'
      ) {
        node.properties['data-task-index'] = index++
      }
      node.children?.forEach(visit)
    }
    visit(tree)
  }
}

const remarkPlugins = [remarkGfm]
const rehypePlugins = [rehypeTaskIndex]

const Links = createContext<{ embeds: string[]; chips: WikiTarget[] }>({
  embeds: [],
  chips: [],
})
const Tasks = createContext<{
  onToggle?: (index: number) => void
  disabled?: boolean
}>({})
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
    const { embeds, chips } = useContext(Links)
    const embed = embeds[Number(href?.match(/^#tsumiki-embed-(\d+)$/)?.[1])]
    if (embed && children === 'embed')
      return embed.endsWith('.excalidraw') ? <Sketch embed name={embed} /> : <Image embed={embed} />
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
  input({ node, ...props }) {
    const { onToggle, disabled } = useContext(Tasks)
    const index = node?.properties['data-task-index']
    if (props.type === 'checkbox' && onToggle && typeof index === 'number') {
      return (
        <input
          {...props}
          checked={Boolean(props.checked)}
          disabled={Boolean(disabled)}
          onChange={() => onToggle(index)}
        />
      )
    }
    return <input {...props} />
  },
}
function expand(body: string, targets: WikiTarget[]) {
  const byName = lookup(targets)
  const chips: WikiTarget[] = []
  const embeds: string[] = []
  const embedded = replaceWiki(
    body,
    (key) => '[embed](#tsumiki-embed-' + (embeds.push(key) - 1) + ')',
    true,
  )
  const text = replaceWiki(embedded, (key) => {
    const target = byName.get(key)
    if (target) return '[wiki](#tsumiki-wiki-' + (chips.push(target) - 1) + ')'
  })
  return { text, chips, embeds }
}
type Source = ReturnType<typeof expand>

const none: WikiTarget[] = []
// Long texts take a while to parse, so typing next to a preview must not repeat it.
export const MarkdownText = memo(function MarkdownText({
  children,
  targets = none,
  onSketch,
  onToggleTask,
  tasksDisabled,
}: {
  children: string
  targets?: WikiTarget[]
  // Tells whether the dialog of an embedded sketch is open. It closes along with this text.
  onSketch?: (open: boolean) => void
  onToggleTask?: (index: number) => void
  tasksDisabled?: boolean
}) {
  const source = useMemo(() => expand(children, targets), [children, targets])
  const tasks = useMemo(
    () => ({ onToggle: onToggleTask, disabled: tasksDisabled }),
    [onToggleTask, tasksDisabled],
  )
  const safe = useSafeMarkdown(source.text)
  // Keep the previous version on screen while a longer one is checked.
  const [shown, setShown] = useState<Source | null>(null)
  if (safe && shown !== source) setShown(source)
  // A live update could move the embed and unmount its editor along with the unsaved drawing.
  const [frozen, setFrozen] = useState<Source | null>(null)
  const visible = frozen ?? (safe ? source : safe === undefined ? shown : null)
  if (!visible) return <pre className="whitespace-pre-wrap">{children}</pre>
  const { text, chips, embeds } = visible
  return (
    <SketchOpen
      value={(open) => {
        setFrozen(open ? visible : null)
        onSketch?.(open)
      }}
    >
      <Links value={{ embeds, chips }}>
        <Tasks value={tasks}>
          <div className="markdown">
            <Markdown
              skipHtml
              remarkPlugins={remarkPlugins}
              rehypePlugins={rehypePlugins}
              disallowedElements={['img']}
              components={components}
            >
              {text}
            </Markdown>
          </div>
        </Tasks>
      </Links>
    </SketchOpen>
  )
})
