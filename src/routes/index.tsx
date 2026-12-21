import { createFileRoute } from '@tanstack/react-router'
import {
  CircleDashed,
  Circle,
  CircleCheck,
  CircleFadingPlus,
  CircleDotDashed,
  Columns3,
} from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/')({ component: Board })

const columns = [
  { label: 'Backlog', icon: CircleDashed, color: 'text-backlog' },
  { label: 'Todo', icon: Circle, color: 'text-todo' },
  { label: 'In progress', icon: CircleFadingPlus, color: 'text-in-progress' },
  { label: 'Review', icon: CircleDotDashed, color: 'text-review' },
]

function Board() {
  return (
    <Page title="Board" project issueViews>
      <div className="overflow-x-auto px-4 pt-5 md:px-6">
        <div className="flex min-w-max gap-4">
          {columns.map(({ label, icon: Icon, color }) => (
            <div
              key={label}
              className="flex min-w-52 flex-1 items-center gap-2 px-0.5 py-1 text-[13px]"
            >
              <Icon size={14} className={color} />
              <span className="font-semibold">{label}</span>
              <span className="text-muted-foreground">0</span>
            </div>
          ))}
          <span className="flex items-center gap-2 rounded-md border border-dashed bg-muted px-3 text-[13px] text-subtle">
            <CircleCheck size={14} className="text-done" />
            Done · 0
          </span>
        </div>
      </div>
      <EmptyState icon={Columns3}>No issues on this board yet</EmptyState>
    </Page>
  )
}
