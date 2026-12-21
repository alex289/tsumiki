import { createFileRoute } from '@tanstack/react-router'
import { Page } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
export const Route = createFileRoute('/')({ component: Board })
function Board() {
  const { view } = useProject()
  return (
    <Page title="Board" project issueViews>
      {view?.current ? <p className="p-6 text-subtle">No issues yet</p> : <ProjectStart />}
    </Page>
  )
}
