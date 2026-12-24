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
  const { tabs, panel, issues } = useFilters('board')
  useItems(view?.issues, view?.statuses)
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const breakpoint = matchMedia('(width < 48rem)')
    const sync = () => setMobile(breakpoint.matches)
    sync()
    breakpoint.addEventListener('change', sync)
    return () => breakpoint.removeEventListener('change', sync)
  }, [])
  return (
    <ProjectPage section="issues" actions={<ProjectSettings />}>
      {view?.current ? (
        <>
          {tabs}
          {panel}
          {mobile ? <MobileBoard issues={issues} /> : <BoardColumns issues={issues} />}
        </>
      ) : (
        <ProjectStart />
      )}
    </ProjectPage>
  )
}
