import { Graph } from './graph'
import { Vault } from './vault'
import { Backlinks } from './backlinks'
import { textCompletion, wikiNavigation } from './wiki-completion'
import { Transaction } from '@codemirror/state'
import { imageInput, insertImages } from './image-insert'
import { ImageButton, useImageUpload } from './image-upload'
import { MarkdownText } from './markdown'
import { useSafeMarkdown } from './safe-markdown'
import { outline } from '../lib/markdown'
import { cn } from '../lib/utils'
import { modes, useDocMode, useFollow, type Mode } from './doc-mode'
import { titleKey } from '../lib/docs'
import { lookup } from '../lib/wiki'
import { changedPart } from '../lib/changed-part'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useDeferredValue,
  useMemo,
  type RefObject,
} from 'react'
import { Link, useBlocker, useNavigate, useSearch } from '@tanstack/react-router'
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view'
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands'
import { classHighlighter } from '@lezer/highlight'
import { syntaxHighlighting } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { Check } from 'lucide-react'
import type { ProjectView } from '../server/domain/projects'
import { changeDoc } from '../lib/doc-api'
import { DocTree, folderPath } from './doc-tree'
import { PinButton } from './pin-button'
import { ProjectTile, useProject } from './projects'
import { Button } from './ui/button'
import { Segments, Segment } from './ui/segments'

type Library = NonNullable<ProjectView['library']>
type Item = NonNullable<Library['selected']>
type Props = { item: Item; project: ProjectView['projects'][number]; nodes: Library['nodes'] }

function useDocument(item: Item, projectId: string, workspaceId: string) {
  const { reload, saveDocumentRef } = useProject()
  const [body, setBody] = useState(item.body)
  const [state, setState] = useState('Saved')
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(item.revision)
  const draft = useRef(item.body)
  const saved = useRef(item)
  const timer = useRef<number | undefined>(undefined)
  const writing = useRef<Promise<boolean> | null>(null)
  const dirty = useCallback(() => !!writing.current || draft.current !== saved.current.body, [])
  // Uploads that will still change the text. Each one tells whether it succeeded.
  const uploads = useRef(new Set<Promise<boolean>>())
  const track = useCallback((inserted: Promise<boolean>) => {
    const upload = inserted.catch(() => false)
    uploads.current.add(upload)
    void upload.then(() => uploads.current.delete(upload))
  }, [])
  // Serialize writes. Keystrokes during a request belong to the next revision.
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (writing.current) return writing.current
    async function write() {
      while (draft.current !== saved.current.body) {
        const body = draft.current
        const { id, revision } = saved.current
        setState('Saving…')
        const result = await changeDoc({
          data: { workspaceId, projectId, command: { action: 'save', body, id, revision } },
        })
        if ('error' in result) throw new Error(result.error)
        saved.current = { ...saved.current, body, revision: result.revision }
      }
      setState('Saved')
      setError('')
      return true
    }
    writing.current = write()
      .catch((err: unknown) => {
        setState('Not saved')
        setFailed(saved.current.revision)
        setError(err instanceof Error ? err.message : 'Could not save your changes.')
        // Another tab or member may have saved a version this page has not received yet.
        void reload()
        return false
      })
      .finally(() => {
        writing.current = null
      })
    return writing.current
  }, [projectId, workspaceId, reload])
  const change = useCallback(
    (text: string) => {
      draft.current = text
      setBody(text)
      setState('Unsaved')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 500)
    },
    [flush],
  )
  // Before the document closes, images have to arrive in the text. A failed one keeps it open, so
  // that the message can be read.
  const finish = useCallback(async () => {
    while (uploads.current.size)
      if ((await Promise.all(uploads.current)).includes(false)) return false
    return flush()
  }, [flush])
  const busy = useCallback(() => dirty() || uploads.current.size > 0, [dirty])
  // Session changes bypass router blockers and must wait for pending writes too.
  useEffect(() => {
    saveDocumentRef.current = finish
    return () => {
      saveDocumentRef.current = null
    }
  }, [saveDocumentRef, finish])
  useBlocker({ shouldBlockFn: async () => busy() && !(await finish()), enableBeforeUnload: busy })
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      if (dirty()) void flush()
    },
    [dirty, flush],
  )
  // Continue from the version that caused the conflict, with either text.
  const resolve = useCallback(
    (keep: boolean) => {
      saved.current = item
      if (!keep) {
        draft.current = item.body
        setBody(item.body)
      }
      void flush()
    },
    [item, flush],
  )
  useEffect(() => {
    if (item.revision > saved.current.revision && !dirty()) {
      saved.current = item
      draft.current = item.body
      setBody(item.body)
    }
  }, [item, dirty])
  const conflict = !!error && item.revision > failed
  return { body, change, flush, finish, track, error, state, conflict, resolve }
}

function MarkdownEditor({
  editorRef,
  body,
  change,
  flush,
  insert,
}: Pick<ReturnType<typeof useDocument>, 'body' | 'change' | 'flush'> & {
  editorRef: RefObject<EditorView | null>
  insert: (view: EditorView, files: File[], position?: number) => void
}) {
  const { view: project, account } = useProject()
  const sources = {
    targets: project?.targets ?? [],
    members: account.members,
    projectId: project?.current?.id,
  }
  const latestSources = useRef(sources)
  useEffect(() => {
    latestSources.current = sources
  })
  const latestInsert = useRef(insert)
  useEffect(() => {
    latestInsert.current = insert
  }, [insert])
  const navigate = useNavigate()
  const { peek, todo } = useSearch({ from: '__root__' })
  const follow = (name: string) => {
    const target = lookup(sources.targets).get(titleKey(name))
    if (target)
      void navigate({
        to: '/docs',
        search: (old) =>
          target.kind === 'issue'
            ? { ...old, todo: undefined, peek: target.id }
            : { project: target.projectId, doc: target.id },
        replace: target.kind === 'issue' && !!(peek ?? todo),
        resetScroll: target.kind === 'doc',
      })
  }
  const latestFollow = useRef(follow)
  useEffect(() => {
    latestFollow.current = follow
  })
  const mount = useRef<HTMLDivElement>(null)

  const [initial] = useState(body)
  useEffect(() => {
    const view = new EditorView({
      parent: mount.current!,
      doc: initial,
      extensions: [
        EditorView.contentAttributes.of({ 'aria-label': 'Document Markdown' }),
        lineNumbers(),
        highlightActiveLine(),
        history(),
        markdown(),
        textCompletion(() => latestSources.current),
        wikiNavigation((name) => latestFollow.current(name)),
        imageInput((...args) => latestInsert.current(...args)),
        syntaxHighlighting(classHighlighter),
        EditorView.lineWrapping,
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              void flush()
              return true
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (
            update.docChanged &&
            update.transactions.some((tr) => !tr.annotation(Transaction.remote))
          )
            change(update.state.doc.toString())
        }),
      ],
    })
    editorRef.current = view
    return () => {
      view.destroy()
      editorRef.current = null
    }
  }, [initial, change, flush, editorRef])
  useEffect(() => {
    const view = editorRef.current
    const change = view && changedPart(view.state.doc.toString(), body)
    if (change)
      view.dispatch({
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
        changes: change,
      })
  }, [body, editorRef])
  return <div ref={mount} className="doc-editor min-w-0" />
}

export function DocEditor({ item, project, nodes }: Props) {
  const { account, view } = useProject()
  const doc = useDocument(item, project.id, account.active.id)
  const images = useImageUpload()
  const insert = (view: EditorView, files: File[], position?: number) =>
    doc.track(insertImages(view, files, images.upload, position))
  const editorRef = useRef<EditorView | null>(null)
  const rendered = useRef<HTMLElement>(null)
  const { frame, wide, mode, choose } = useDocMode()
  const preview = mode === 'Preview'
  const split = mode === 'Split'
  const deferred = useDeferredValue(doc.body)
  const safe = useSafeMarkdown(deferred)
  const [outlined, setOutlined] = useState('')
  const [sketching, setSketching] = useState(false)
  if (safe && outlined !== deferred) setOutlined(deferred)
  const headings = useMemo(() => outline(outlined), [outlined])
  useFollow(split, editorRef, rendered, headings)
  function jump(index: number, offset: number) {
    if (preview) rendered.current?.querySelectorAll('h1,h2,h3,h4,h5,h6')[index]?.scrollIntoView()
    else if (editorRef.current) {
      editorRef.current.focus()
      editorRef.current.dispatch({
        selection: { anchor: Math.min(offset, editorRef.current.state.doc.length) },
        scrollIntoView: true,
      })
    }
  }
  const path = folderPath(nodes, item.parentId)
  return (
    <>
      <header className="@container/header flex min-h-[52px] flex-wrap gap-2 border-b px-4 py-2 md:px-5 items-center text-[13px]">
        <Link
          to="/board"
          search={{ project: project.id }}
          className="flex max-w-48 min-w-0 items-center gap-2 text-subtle hover:underline"
        >
          <ProjectTile id={project.id} />
          <span className="truncate">{project.name}</span>
        </Link>
        <span className="text-divider">/</span>
        <Link
          to="/docs"
          search={{ project: project.id }}
          aria-label="All project docs"
          className="shrink-0 text-subtle hover:underline"
        >
          Docs
        </Link>
        {path && <span className="max-w-40 truncate text-subtle">/ {path}</span>}
        <span className="text-divider">/</span>
        <h1 className="max-w-full truncate font-semibold">{item.title}</h1>
        <output className="ml-auto flex gap-1 items-center text-xs text-subtle">
          {images.uploading ? (
            'Uploading image…'
          ) : (
            <>
              {doc.state === 'Saved' && <Check size={14} className="text-emerald-600" />}
              {doc.state}
            </>
          )}
        </output>
        {!preview && (
          <ImageButton
            choose={(files) => {
              if (editorRef.current) insert(editorRef.current, files)
            }}
          />
        )}
        <PinButton kind="doc" targetId={item.id} />
        <Graph />
        <Vault flush={doc.finish} />
        <Segments
          aria-label="Document mode"
          value={[mode]}
          onValueChange={(values) => {
            if (values[0]) choose(values[0] as Mode)
          }}
        >
          {modes
            .filter((name) => wide || name !== 'Split')
            .map((name) => (
              <Segment key={name} value={name}>
                {name}
              </Segment>
            ))}
        </Segments>
      </header>
      {images.error && (
        <p role="alert" className="px-4 pt-4 text-destructive md:px-6">
          {images.error}
        </p>
      )}
      {doc.error && (
        <div role="alert" className="flex flex-wrap gap-3 items-center p-4 text-destructive">
          {doc.error}
          {doc.conflict ? (
            <>
              <Button size="sm" onClick={() => doc.resolve(true)}>
                Overwrite with my version
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (
                    window.confirm('Your unsaved changes to this document will be lost. Continue?')
                  )
                    doc.resolve(false)
                }}
              >
                Load latest version
              </Button>
            </>
          ) : (
            <>
              Copy your changes before reloading.
              <Button size="sm" onClick={() => doc.flush()}>
                Retry
              </Button>
            </>
          )}
        </div>
      )}
      <div ref={frame} className="@container/doc">
        {/* Next to an open issue, the text gets the space and the details move below it. */}
        <div className="grid grid-cols-1 @min-[60rem]/doc:grid-cols-[minmax(0,1fr)_246px]">
          <div className={cn('min-w-0', split && 'grid grid-cols-2 items-start')}>
            <div hidden={preview} className="min-w-0">
              <MarkdownEditor
                editorRef={editorRef}
                body={doc.body}
                change={doc.change}
                flush={doc.flush}
                insert={insert}
              />
            </div>
            {(preview || split || sketching) && (
              <article
                // An open sketch would lose its changes if a smaller window removed the preview.
                hidden={!preview && !split}
                ref={rendered}
                aria-label="Document preview"
                className={cn(
                  'doc-preview p-5 text-[15px] md:py-6',
                  split
                    ? 'sticky top-0 h-[calc(100dvh-53px)] min-w-0 overflow-y-auto border-l md:px-8'
                    : 'min-h-[50dvh] @min-[60rem]/doc:min-h-[calc(100dvh-53px)] md:px-10',
                )}
              >
                {/* The editor stays fast while the other side catches up. */}
                <MarkdownText targets={view?.targets} onSketch={setSketching}>
                  {split ? deferred : doc.body}
                </MarkdownText>
              </article>
            )}
          </div>
          <aside
            aria-label="Document details"
            className="border-t p-4 text-[13px] @min-[60rem]/doc:border-t-0 @min-[60rem]/doc:border-l"
          >
            <DocTree compact />
            <Backlinks />
            {!!headings.length && (
              <nav aria-label="Outline" className="mb-6 grid gap-1">
                <h2 className="font-semibold mb-1 text-xs text-subtle">Outline</h2>
                {headings.map((heading, i) => (
                  <button
                    key={heading.offset}
                    className="truncate text-left hover:underline"
                    style={{ paddingLeft: (heading.depth - 1) * 12 }}
                    onClick={() => jump(i, heading.offset)}
                  >
                    {heading.title}
                  </button>
                ))}
              </nav>
            )}
            <p className="text-xs text-subtle">
              Last edited by {item.editor} ·{' '}
              {new Intl.DateTimeFormat('en', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: account.timeZone,
              }).format(item.updatedAt)}
            </p>
          </aside>
        </div>
      </div>
    </>
  )
}
