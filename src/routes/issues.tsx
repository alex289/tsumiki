import { createFileRoute } from '@tanstack/react-router'
import { Page } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
export const Route = createFileRoute('/issues')({ component: Issues })
function Issues() {
  const { view } = useProject()
  return (
    <Page title="Issues" project issueViews>
      {view?.current ? <p className="p-6 text-subtle">No issues yet</p> : <ProjectStart />}
    </Page>
  )
}
