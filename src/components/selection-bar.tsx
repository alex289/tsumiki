import {
  CalendarDays,
  CircleCheck,
  CircleDot,
  CircleUserRound,
  FolderInput,
  Moon,
  SignalHigh,
  Tag,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useItemActions, type Field } from './item-actions'
import { useProject } from './projects'
import { useSelection } from './selection'
import { Button } from './ui/button'

// Changes all selected items of a list. The shortcuts for single items do the same.
export function SelectionBar() {
  const { shell } = useProject()
  const { active, chosen, clear } = useSelection()
  const { complete, completion, openMenu } = useItemActions()
  if (!active) return null
  const todos = chosen.length > 0 && chosen.every((i) => !i.projectId)
  const projects = new Set(chosen.map((i) => i.projectId))
  const issues = [...projects].filter(Boolean)
  const actions: [Field, string, LucideIcon, string | false][] = [
    ...(todos
      ? []
      : ([['status', 'Status', CircleDot, issues.length > 1 && 'Select issues of one project']] as [
          Field,
          string,
          LucideIcon,
          string | false,
        ][])),
    ['assignee', 'Assignee', CircleUserRound, false],
    ['priority', 'Priority', SignalHigh, false],
    ['due', 'Due date', CalendarDays, false],
    ['snooze', 'Snooze', Moon, false],
    ['labels', 'Labels', Tag, projects.size > 1 && 'Select items of one project'],
    ...(todos && shell?.projects.length
      ? ([['project', 'Move', FolderInput, false]] as [Field, string, LucideIcon, false][])
      : []),
  ]
  const { closed, changed } = completion(chosen)
  const button = 'max-md:size-10 max-md:px-0'
  return (
    <div
      id="selection-bar"
      role="toolbar"
      aria-label="Selected items"
      className="fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-[calc(100vw-1rem)] items-center gap-0.5 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg md:bottom-5"
    >
      <output className="px-2 text-[13px] font-medium whitespace-nowrap tabular-nums md:px-3">
        {chosen.length}
        <span className="max-md:sr-only"> selected</span>
      </output>
      {actions.map(([field, label, Icon, reason]) => (
        <Button
          key={field}
          variant="ghost"
          data-bulk={field}
          aria-label={label}
          title={reason || label}
          disabled={!chosen.length || !!reason}
          className={button}
          onClick={(e) => openMenu(field, chosen, e.currentTarget)}
        >
          <Icon />
          <span className="max-lg:hidden">{label}</span>
        </Button>
      ))}
      <Button
        variant="ghost"
        aria-label={closed ? 'Reopen' : 'Mark as done'}
        title={closed ? 'Reopen (X)' : 'Mark as done (X)'}
        disabled={!changed.length}
        className={button}
        onClick={() => void complete(chosen)}
      >
        <CircleCheck />
        <span className="max-lg:hidden">{closed ? 'Reopen' : 'Done'}</span>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        className={button}
        onClick={clear}
      >
        <X />
      </Button>
    </div>
  )
}
