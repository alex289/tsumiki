import { BasicIssues } from '../components/issue-form'
import { createFileRoute } from '@tanstack/react-router'
import { Page } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
export const Route = createFileRoute('/issues')({ component: Issues })
function Issues() {
  const { view } = useProject()
  return (
    <Page title="Issues" project issueViews>
      {view?.current ? <BasicIssues /> : <ProjectStart />}
    </Page>
  )
}
