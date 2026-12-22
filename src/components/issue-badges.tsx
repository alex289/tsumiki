import { providerNames } from '../lib/connectors'
import { LockKeyhole, Circle, CircleCheck, CircleDashed, CircleX, OctagonAlert } from 'lucide-react'
import { priorities } from '../lib/project'
import type { ProjectView } from '../server/domain/projects'
import type { Issue } from './issue-form'
import { useProject } from './projects'
export type Status = ProjectView['statuses'][number]

export function StatusIcon({ status: s }: { status: Status }) {
  const Icon = {
    Todo: Circle,
    Done: CircleCheck,
    Cancelled: CircleX,
    Backlog: CircleDashed,
    'In Progress': null,
  }[s.category]
  return Icon ? (
    <Icon size={14} color={s.color} aria-hidden />
  ) : (
    <span
      aria-hidden
      className="size-3.5 rounded-full border-2 border-current p-px"
      style={{ color: s.color }}
    >
      <span
        className="block h-full rounded-full"
        style={{
          background:
            'conic-gradient(currentColor ' + (s.name === 'Review' ? 75 : 50) + '%,transparent 0)',
        }}
      />
    </span>
  )
}
export function Priority({ value }: { value: Issue['priority'] }) {
  const level = priorities.indexOf(value)
  return (
    <span title={value + ' priority'} className="inline-flex items-end gap-[2px]">
      <span className="sr-only">{value} priority</span>
      {level === 4 ? (
        <OctagonAlert size={14} className="text-destructive" />
      ) : (
        [1, 2, 3].map((n) => (
          <span
            key={n}
            className={
              'w-[3px] rounded-[1px] ' + (level >= n ? 'bg-secondary-foreground' : 'bg-divider')
            }
            style={{ height: 4 * n }}
          />
        ))
      )}
    </span>
  )
}
export function Labels({ issue }: { issue: Issue }) {
  const { view } = useProject()
  return (
    <>
      {issue.external?.labels.map((label, i) => (
        <span
          key={'source' + i}
          title={providerNames[issue.external!.provider] + ' · Read-only'}
          className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] leading-4 text-secondary-foreground max-w-full"
        >
          <span className="size-1.5 shrink-0 rounded-full" style={{ background: label.color }} />
          <span className="truncate">{label.name}</span>
          <LockKeyhole size={10} aria-label="Source label" />
        </span>
      ))}
      {view?.labels
        .filter((l) => issue.labelIds.includes(l.id))
        .map((l) => (
          <span
            key={l.id}
            className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] leading-4 text-secondary-foreground max-w-full"
          >
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: l.color }} />
            <span className="truncate">{l.name}</span>
          </span>
        ))}
    </>
  )
}
// Keeps the assignment of someone who left when an edit does not touch it.
export function FormerMember({ id }: { id?: string | null }) {
  const { account } = useProject()
  if (!id || account.members.some((m) => m.userId === id)) return null
  return <option value={id}>Former member</option>
}
export function Avatar({ id }: { id: string | null }) {
  const { account } = useProject()
  const person = account.members.find((m) => m.userId === id)
  if (!person) return null
  return (
    <span
      aria-label={person.name}
      title={person.name}
      className="inline-grid size-[22px] shrink-0 place-items-center rounded-full bg-border text-[10px] font-semibold text-secondary-foreground"
    >
      {person.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()}
    </span>
  )
}
