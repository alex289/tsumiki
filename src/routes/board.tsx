import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { BoardColumns } from '../components/board'
import { useFilters } from '../components/filters'
import { useItems } from '../components/item-actions'
import { MobileBoard } from '../components/mobile-board'
import { ProjectPage } from '../components/page'
import { ProjectStart, useProject } from '../components/projects'
import { ProjectSettings } from '../components/project-settings'

export const Route = createFileRoute('/board')({ component: Board })
function Board() {
  const { view } = useProject()
  const { views, toggle, panel, issues } = useFilters('board')
  useItems(view?.issues, view?.statuses, view?.labels, view?.current?.effortMode)
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const breakpoint = matchMedia('(width < 48rem)')
    const sync = () => setMobile(breakpoint.matches)
    sync()
    breakpoint.addEventListener('change', sync)
    return () => breakpoint.removeEventListener('change', sync)
  }, [])
  return (
    // The columns scroll on their own, so their titles and the header stay in view.
    <div className="md:flex md:h-dvh md:flex-col">
      <ProjectPage
        section="issues"
        views={view?.current && views}
        actions={
          <>
            {view?.current && toggle}
            <ProjectSettings />
          </>
        }
      >
        {view?.current ? (
          <>
            {panel}
            {mobile ? <MobileBoard issues={issues} /> : <BoardColumns issues={issues} />}
          </>
        ) : (
          <ProjectStart />
        )}
      </ProjectPage>
    </div>
  )
}
