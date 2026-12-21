import { createFileRoute, Link } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { DocActions, DocTree, folderPath } from '../components/doc-tree'
import { Page, EmptyState } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'

export const Route = createFileRoute('/docs')({ component: Docs })
function Docs() {
  const { view } = useProject()
  const { doc } = Route.useSearch()
  const library = view?.library
  const item = library?.selected
  if (!view?.current || !library || !item || item.id !== doc)
    return (
      <Page
        title="Docs"
        project
        actions={
          <div className="flex gap-2">
            <DocActions />
          </div>
        }
      >
        {!view?.current ? (
          <ProjectStart />
        ) : !library ? (
          <output className="block p-5">Loading docs…</output>
        ) : (
          <>
            <div className="md:hidden p-4">
              <DocTree />
            </div>
            <EmptyState icon={FileText}>
              {!library.nodes.length
                ? 'No documents yet'
                : doc
                  ? 'Opening document…'
                  : 'Select a document or create one'}
            </EmptyState>
          </>
        )}
      </Page>
    )
  const path = folderPath(library.nodes, item.parentId)
  return (
    <>
      <header className="flex min-h-[63px] flex-wrap gap-2 border-b px-4 py-3.5 md:px-6 items-center text-[13px]">
        <Link
          to="/docs"
          search={{ project: view.current.id }}
          className="text-subtle hover:underline"
        >
          {view.current.name}
        </Link>
        {path && <span className="truncate text-subtle">/ {path}</span>}
        <span className="text-divider">/</span>
        <h1 className="truncate font-semibold">{item.title}</h1>
      </header>
      <pre className="p-8">{item.body}</pre>
    </>
  )
}
