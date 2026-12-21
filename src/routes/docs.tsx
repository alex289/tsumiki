import { Graph } from '../components/graph'
import { Vault } from '../components/vault'
import { DocEditor } from '../components/doc-editor'
import { createFileRoute } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { DocActions, DocTree } from '../components/doc-tree'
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
          <div className="flex gap-2 flex-wrap">
            <Graph />
            <Vault />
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
                  ? library.requestedId === doc
                    ? 'Document unavailable'
                    : 'Opening document…'
                  : 'Select a document or create one'}
            </EmptyState>
          </>
        )}
      </Page>
    )
  return <DocEditor key={item.id} item={item} project={view.current} nodes={library.nodes} />
}
