import { Graph } from '../components/graph'
import { Vault } from '../components/vault'
import { DocEditor } from '../components/doc-editor'
import { createFileRoute } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { DocActions, DocTree } from '../components/doc-tree'
import { EmptyState, ProjectPage } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'

export const Route = createFileRoute('/docs')({ component: Docs })
function Docs() {
  const { view } = useProject()
  const { doc } = Route.useSearch()
  const library = view?.library
  const item = library?.selected
  if (view?.current && library && item && item.id === doc)
    return <DocEditor key={item.id} item={item} project={view.current} nodes={library.nodes} />

  return (
    <ProjectPage
      section="docs"
      actions={
        library && (
          <>
            <Graph />
            <Vault />
          </>
        )
      }
    >
      {!view?.current ? (
        <ProjectStart />
      ) : !library ? (
        <output className="block p-5 text-subtle">Loading docs…</output>
      ) : doc && library.requestedId !== doc ? (
        <output className="block p-5 text-subtle">Opening document…</output>
      ) : (
        <div className="max-w-5xl p-4 md:p-6">
          {doc && (
            <p role="alert" className="mb-4 text-subtle">
              Document unavailable
            </p>
          )}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold tracking-tight">Project files</h2>
            <div className="flex flex-wrap gap-2">
              <DocActions />
            </div>
          </div>
          {library.nodes.length || view.sketches.length ? (
            <div className="rounded-lg border p-2">
              <DocTree />
            </div>
          ) : (
            <EmptyState icon={FileText}>
              No documents yet. Create a doc or import a vault to get started.
            </EmptyState>
          )}
        </div>
      )}
    </ProjectPage>
  )
}
