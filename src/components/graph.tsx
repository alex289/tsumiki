import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Network, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useProject } from './projects'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog'
import { Input } from './ui/input'
import type { ProjectView } from '../server/domain/projects'

type Library = NonNullable<ProjectView['library']>
type Node = { id: string; title: string; x: number; y: number; neighbors: Set<string> }

// Place neighbors in successive columns. Separate components and pack isolated docs
// into their own rows so labels remain readable even in a sparse project.
function layout(library: Library) {
  const nodes = new Map<string, Node>()
  for (const doc of library.nodes)
    if (doc.kind === 'doc')
      nodes.set(doc.id, { id: doc.id, title: doc.title, x: 0, y: 0, neighbors: new Set() })
  const edges = library.edges.map(({ from, to }) => {
    const a = nodes.get(from)!,
      b = nodes.get(to)!
    a.neighbors.add(b.id)
    b.neighbors.add(a.id)
    return { a, b }
  })
  const sorted = [...nodes.values()].sort((a, b) => b.neighbors.size - a.neighbors.size)
  const visited = new Set<string>()
  const groups: Node[][][] = []
  const isolated: Node[] = []
  let columns = 1
  for (const root of sorted) {
    if (!root.neighbors.size) {
      isolated.push(root)
      continue
    }
    if (visited.has(root.id)) continue
    const group: Node[][] = []
    let layer = [root]
    visited.add(root.id)
    while (layer.length) {
      group.push(layer)
      const next: Node[] = []
      for (const node of layer)
        for (const id of node.neighbors)
          if (!visited.has(id)) {
            visited.add(id)
            next.push(nodes.get(id)!)
          }
      layer = next
    }
    columns = Math.max(columns, group.length)
    groups.push(group)
  }
  columns = Math.max(columns, Math.min(4, isolated.length))
  let y = 0
  for (const group of groups) {
    const height = group.reduce((n, column) => Math.max(n, column.length), 1) * 88
    group.forEach((column, i) =>
      column.forEach((node, j) => {
        node.x = (i + (columns - group.length) / 2) * 200 + 100
        node.y = y + (height * (j + 0.5)) / column.length
      }),
    )
    y += height + 24
  }
  isolated.forEach((node, i) => {
    node.x = (i % columns) * 200 + 100
    node.y = y + Math.floor(i / columns) * 88 + 44
  })
  return {
    nodes,
    edges,
    width: columns * 200,
    height: y + Math.ceil(isolated.length / columns) * 88,
  }
}
export function Graph() {
  const [open, setOpen] = useState(false)
  const { view } = useProject()
  if (!view?.library || !view.current) return null
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" aria-label="Graph" />}>
        <Network />
        <span className="@max-4xl/header:sr-only">Graph</span>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="inset-3 top-3 left-3 flex h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden bg-background p-0 sm:max-w-none md:inset-[6%] md:top-[6%] md:left-[6%] md:h-[88dvh] md:w-[88vw]"
      >
        {open && (
          <Canvas library={view.library} project={view.current.id} close={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}
function Canvas({
  library,
  project,
  close,
}: {
  library: Library
  project: string
  close: () => void
}) {
  const { nodes, edges, width, height } = useMemo(() => layout(library), [library])
  const [query, setQuery] = useState('')
  const [hover, setHover] = useState('')
  const [zoom, setZoom] = useState(1)
  const navigate = useNavigate()
  const active = nodes.get(hover)
  const matches = (node: Node) => node.title.toLowerCase().includes(query.trim().toLowerCase())
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-4">
        <DialogTitle className="mr-auto font-semibold">Document graph</DialogTitle>
        <Input
          className="max-w-48"
          aria-label="Find a document"
          placeholder="Find a document"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Zoom out"
          disabled={zoom <= 0.5}
          onClick={() => setZoom(zoom - 0.25)}
        >
          <ZoomOut />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Zoom in"
          disabled={zoom >= 2}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <ZoomIn />
        </Button>
        <DialogClose render={<Button size="icon-sm" variant="ghost" aria-label="Close graph" />}>
          <X />
        </DialogClose>
      </div>
      <div className="grid flex-1 overflow-auto bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-size-[18px_18px]">
        {nodes.size ? (
          <svg
            aria-label="Document links"
            className="m-auto"
            width={width * zoom}
            height={height * zoom}
            viewBox={'0 0 ' + width + ' ' + height}
          >
            <defs>
              <marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
                <path d="M0 0L6 3L0 6Z" fill="currentColor" />
              </marker>
            </defs>
            {edges.map(({ a, b }) => {
              const dx = b.x - a.x,
                dy = b.y - a.y
              const length = Math.hypot(dx, dy) || 1
              const path =
                a === b
                  ? 'M' + a.x + ' ' + (a.y - 8) + 'c-35 -39 35 -39 9 0'
                  : 'M' +
                    a.x +
                    ' ' +
                    a.y +
                    ' L' +
                    (b.x - (dx * 16) / length) +
                    ' ' +
                    (b.y - (dy * 16) / length)
              return (
                <path
                  key={a.id + b.id}
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  markerEnd="url(#arrow)"
                  strokeWidth={1.5}
                  className={
                    hover === a.id || hover === b.id ? 'text-brand' : 'text-subtle opacity-50'
                  }
                />
              )
            })}
            {Array.from(nodes.values(), (node) => (
              <a
                key={node.id}
                href={'/docs?' + new URLSearchParams({ project, doc: node.id })}
                aria-label={node.title}
                onClick={(event) => {
                  event.preventDefault()
                  close()
                  void navigate({ to: '/docs', search: { project, doc: node.id } })
                }}
                onMouseEnter={() => setHover(node.id)}
                onMouseLeave={() => setHover('')}
                onFocus={() => setHover(node.id)}
                onBlur={() => setHover('')}
                style={{
                  opacity:
                    matches(node) && (!active || active === node || active.neighbors.has(node.id))
                      ? 1
                      : 0.25,
                }}
              >
                <title>{node.title}</title>
                <rect x={node.x - 92} y={node.y - 15} width={184} height={50} fill="transparent" />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={active === node ? 12 : 9}
                  className={node.neighbors.size ? 'fill-brand' : 'fill-subtle'}
                />
                <text
                  x={node.x}
                  y={node.y + 27}
                  textAnchor="middle"
                  className="fill-foreground text-[13px] font-medium"
                  stroke="var(--background)"
                  strokeWidth="5"
                  paintOrder="stroke"
                >
                  {node.title.length > 21 ? node.title.slice(0, 20) + '…' : node.title}
                </text>
              </a>
            ))}
          </svg>
        ) : (
          <p className="m-auto text-subtle">Create a document to start your graph.</p>
        )}
      </div>
      <p className="border-t px-5 py-3 text-xs text-subtle">
        {nodes.size} docs · {edges.length} links ·{' '}
        {active ? active.title : 'Select a document to open it'}
      </p>
    </>
  )
}
