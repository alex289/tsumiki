import { Link, useHydrated, useRouterState, useSearch } from '@tanstack/react-router'

const sections = [
  { label: 'Account', hash: '' },
  { label: 'Notifications', hash: 'alerts' },
  { label: 'Workspace', hash: 'workspace' },
  { label: 'Integrations', hash: '' },
] as const

export function useSettingsSection() {
  const hydrated = useHydrated()
  const hash = useRouterState({ select: (s) => s.location.hash })
  if (!hydrated) return 'Account'
  if (['workspace', 'invite', 'create-workspace'].includes(hash)) return 'Workspace'
  if (['alerts', 'reminders', 'notifications'].includes(hash)) return 'Notifications'
  return 'Account'
}

export function SettingsNav() {
  const section = useSettingsSection()
  const currentHash = useRouterState({ select: (s) => s.location.hash })
  const { project } = useSearch({ from: '__root__' })
  return (
    <nav
      aria-label="Settings sections"
      className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] max-[365px]:grid max-[365px]:grid-cols-2 max-[365px]:justify-items-start max-lg:basis-full md:gap-x-5 lg:ml-6"
    >
      {sections.map(({ label, hash }) => (
        <Link
          key={label}
          to={label === 'Integrations' ? '/settings/integrations' : '/settings'}
          hash={section === label && hash ? currentHash : hash}
          search={{ project }}
          activeOptions={{ exact: true, includeHash: true, includeSearch: false }}
          className="relative py-2 font-medium text-subtle hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-0 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-0.5 aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-brand"
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
