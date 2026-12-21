import { BasicIssues } from '../components/issue-form'
import { StatusSettings } from '../components/status-settings'
import { createFileRoute } from '@tanstack/react-router'
import { Page } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
export const Route = createFileRoute('/')({ component: Board })
function Board() {
  const { view } = useProject()
  return (
    <Page title="Board" project issueViews>
      {view?.current ? (
        <>
          <div className="flex items-center gap-4 p-5 overflow-auto">
            <StatusSettings />
            {view.statuses.map((s) => (
              <span key={s.id} className="flex gap-2 items-center whitespace-nowrap">
                <span className="size-3 rounded-full" style={{ background: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
          <BasicIssues />
        </>
      ) : (
        <ProjectStart />
      )}
    </Page>
  )
}
