import { useState, useEffect } from 'react'
import { MobileBoard } from '../components/mobile-board'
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
  const filters = useFilters('board')
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const breakpoint = matchMedia('(width < 48rem)')
    const sync = () => setMobile(breakpoint.matches)
    sync()
    breakpoint.addEventListener('change', sync)
    return () => breakpoint.removeEventListener('change', sync)
  }, [])
  if (mobile && view?.current) return <MobileBoard {...filters} />
  const { button, panel, issues } = filters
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
