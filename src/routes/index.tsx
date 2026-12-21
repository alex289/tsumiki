import { useFilters } from '../components/filters'
import { createFileRoute } from '@tanstack/react-router'
import { BoardColumns } from '../components/board'
import { StatusSettings } from '../components/status-settings'
import { NewIssue } from '../components/issue-form'
import { Page } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
export const Route = createFileRoute('/')({ component: Board })
function Board() {
  const { view } = useProject()
  const { button, panel, issues } = useFilters()
  return (
    <Page
      title="Board"
      project
      issueViews
      actions={
        view?.current && (
          <>
            <StatusSettings />
            {button}
            <NewIssue />
          </>
        )
      }
    >
      {view?.current ? (
        <>
          {panel}
          <BoardColumns issues={issues} />
        </>
      ) : (
        <ProjectStart />
      )}
    </Page>
  )
}
