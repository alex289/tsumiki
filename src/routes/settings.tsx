import { Calendar } from '../components/calendar'
import { NotificationSettings } from '../components/notification-settings'
import {
  Link,
  createFileRoute,
  useLoaderData,
  useRouter,
  useHydrated,
} from '@tanstack/react-router'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, Copy, LogOut, Plus, UserPlus, X } from 'lucide-react'
import { authRequest } from '../components/account-access'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { updateAccount } from '../lib/account'
import { actionSchema, themes, registrationModes } from '../lib/workspace'

export const Route = createFileRoute('/settings')({ component: Settings })

const selectClass = 'h-9 max-w-full rounded-md border bg-background px-2.5 text-sm'
const buttonClass = 'h-9 gap-2 text-[13px]'
function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-5">
      <h2 className="mb-3 text-lg font-semibold tracking-tight">{title}</h2>
      <div className="grid gap-4 rounded-xl border p-5 shadow-xs">{children}</div>
    </section>
  )
}

function Settings() {
  const hydrated = useHydrated()
  const { account, policy } = useLoaderData({ from: '__root__' })
  const router = useRouter()
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ section: string; error?: string }>()
  if (!account) return null
  const { active } = account
  const canInvite = !active.personalOwnerId && active.role !== 'member'

  async function save(input: unknown, section: string) {
    const parsed = actionSchema.safeParse(input)
    if (!parsed.success) {
      setNotice({ section, error: 'Check your entries and try again.' })
      return
    }
    setPending(true)
    setNotice(undefined)
    try {
      const result = await updateAccount({ data: parsed.data })
      if (result.error) {
        setNotice({ section, error: result.error })
        return
      }
      if (result.link) {
        setLink(result.link)
        setCopied(false)
      }
      await router.invalidate()
      setNotice({ section })
    } catch {
      setNotice({ section, error: 'Unable to save. Please try again.' })
    } finally {
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault()
    if (action === 'invite') setLink('')
    void save(
      { action, workspaceId: active.id, ...Object.fromEntries(new FormData(event.currentTarget)) },
      action,
    )
  }
  function feedback(section: string) {
    if (notice?.section !== section) return null
    return notice.error ? (
      <p role="alert" className="text-sm text-destructive">
        {notice.error}
      </p>
    ) : (
      <output className="text-xs text-subtle">Saved</output>
    )
  }

  return (
    <Page
      title="Settings"
      tabs={
        <Link
          className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
          to="/settings/integrations"
        >
          Integrations
        </Link>
      }
    >
      <fieldset disabled={!hydrated} className="grid max-w-3xl gap-7 p-4 md:p-8">
        <Section title="Profile">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{account.email}</p>
              <p className="text-xs text-muted-foreground">
                {account.instanceAdmin ? 'Instance administrator' : 'Account'}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={async () => {
                if ((await authRequest('sign-out')).ok) location.replace('/')
              }}
            >
              <LogOut />
              Sign out
            </Button>
          </div>
          <form
            onSubmit={(event) => submit(event, 'profile')}
            className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
          >
            <label htmlFor="name" className="grid gap-1.5">
              Display name
              <Input name="name" id="name" required maxLength={100} defaultValue={account.name} />
            </label>
            <label htmlFor="zone" className="grid gap-1.5">
              Time zone
              <Input
                id="zone"
                name="timeZone"
                list="zones"
                required
                defaultValue={account.timeZone}
              />
            </label>
            <datalist id="zones">
              {hydrated &&
                ['UTC', ...Intl.supportedValuesOf('timeZone')].map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
            </datalist>
            <Button className={buttonClass} type="submit" disabled={pending}>
              Save profile
            </Button>
          </form>
          {feedback('profile')}
          <fieldset disabled={pending}>
            <legend className="mb-1.5">Theme</legend>
            <div className="inline-flex rounded-lg bg-accent p-1">
              {themes.map((theme) => (
                <button
                  key={theme}
                  type="button"
                  aria-pressed={account.theme === theme}
                  className="min-h-9 rounded-md px-4 text-[13px] text-subtle aria-pressed:bg-background aria-pressed:shadow-xs aria-pressed:text-foreground"
                  onClick={() => save({ action: 'theme', theme }, 'theme')}
                >
                  {theme[0].toUpperCase() + theme.slice(1)}
                </button>
              ))}
            </div>
          </fieldset>
          {feedback('theme')}
        </Section>
        <Section title="Default reminders" id="reminders">
          <p className="text-sm text-subtle">
            Leave a field empty to turn off automatic reminders. New deadlines use your profile time
            zone.
          </p>
          <form
            className="flex flex-wrap gap-3 items-end"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              void save(
                {
                  action: 'defaults',
                  timedMinutes: data.get('minutes') ? Number(data.get('minutes')) : null,
                  allDayTime: data.get('time') || null,
                },
                'defaults',
              )
            }}
          >
            <label htmlFor="default-minutes">
              Minutes before timed deadlines
              <Input
                type="number"
                min={0}
                id="default-minutes"
                placeholder="Off"
                name="minutes"
                defaultValue={account.defaults.timedMinutes ?? ''}
              />
            </label>
            <label htmlFor="default-time">
              Time on all-day deadlines
              <Input
                id="default-time"
                type="time"
                name="time"
                defaultValue={account.defaults.allDayTime ?? ''}
              />
            </label>
            <Button type="submit" disabled={pending}>
              Save reminders
            </Button>
          </form>
          {feedback('defaults')}
        </Section>
        <Section title="Calendar subscription">
          <Calendar workspaceId={active.id} enabled={account.calendarEnabled} />
        </Section>
        <Section title="Notifications" id="notifications">
          <NotificationSettings workspaceId={active.id} />
        </Section>
        <Section title="Members" id="invite">
          <p className="text-sm text-subtle">
            {active.name} ·{' '}
            {active.personalOwnerId
              ? 'Only you'
              : account.members.length === 1
                ? '1 member'
                : account.members.length + ' members'}
          </p>
          <ul className="divide-y">
            {account.members.map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{person.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{person.email}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {active.role === 'owner' && person.role !== 'owner' ? (
                    <select
                      className={selectClass}
                      disabled={pending}
                      aria-label={'Role for ' + person.email}
                      value={person.role}
                      onChange={(event) =>
                        save(
                          {
                            action: 'role',
                            role: event.target.value,
                            workspaceId: active.id,
                            memberId: person.id,
                          },
                          'role',
                        )
                      }
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  ) : (
                    <span className="text-[13px] text-subtle capitalize">{person.role}</span>
                  )}
                  {canInvite &&
                    (person.role === 'member' ||
                      (person.role === 'admin' && active.role === 'owner')) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={pending}
                        aria-label={'Remove ' + person.email}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Remove ${person.name} from ${active.name}? Their access, API keys and agent connections for this workspace end immediately. Their issues, docs and comments stay.`,
                            )
                          )
                            void save(
                              { action: 'remove', workspaceId: active.id, memberId: person.id },
                              'role',
                            )
                        }}
                      >
                        <X />
                      </Button>
                    )}
                </div>
              </li>
            ))}
          </ul>
          {feedback('role')}
          {account.invitations.length > 0 && (
            <div>
              <h3 className="font-medium">Pending invitations</h3>
              <ul className="divide-y">
                {account.invitations.map((invite) => (
                  <li key={invite.id} className="flex items-center justify-between gap-3 py-2">
                    <p className="min-w-0 truncate">{invite.email}</p>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[13px] text-subtle capitalize">{invite.role}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={pending}
                        aria-label={'Cancel invitation for ' + invite.email}
                        onClick={() => {
                          setLink('')
                          void save(
                            {
                              action: 'cancelInvite',
                              workspaceId: active.id,
                              invitationId: invite.id,
                            },
                            'cancelInvite',
                          )
                        }}
                      >
                        <X />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {feedback('cancelInvite')}
          {canInvite && (
            <>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => submit(event, 'invite')}
              >
                <label htmlFor="recipient" className="grid flex-1 gap-1.5">
                  Invite by email address
                  <Input
                    id="recipient"
                    required
                    name="email"
                    type="email"
                    placeholder="name@example.com"
                  />
                </label>
                <select name="role" className={selectClass} aria-label="Invitation role">
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <Button type="submit" disabled={pending} className={buttonClass}>
                  <UserPlus />
                  Create invite link
                </Button>
              </form>
              {link ? (
                <div className="grid gap-2">
                  <label htmlFor="invite-link" className="text-[13px] text-subtle">
                    Share this link privately with the invited person.
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="invite-link"
                      readOnly
                      value={link}
                      onFocus={(event) => event.target.select()}
                    />
                    <Button
                      className={buttonClass}
                      variant="outline"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link)
                          setCopied(true)
                        } catch {
                          document.getElementById('invite-link')?.focus()
                        }
                      }}
                    >
                      {copied ? <Check /> : <Copy />}
                      {copied ? 'Copied' : 'Copy link'}
                    </Button>
                  </div>
                </div>
              ) : (
                feedback('invite')
              )}
            </>
          )}
        </Section>
        <Section title="Create a shared workspace" id="create-workspace">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => submit(event, 'create')}
          >
            <label htmlFor="workspace-name" className="grid flex-1 gap-1.5">
              Workspace name
              <Input name="name" id="workspace-name" required maxLength={100} />
            </label>
            <Button className={buttonClass} disabled={pending} type="submit">
              <Plus />
              Create workspace
            </Button>
          </form>
          {feedback('create')}
        </Section>
        <Section title="Login & OIDC">
          <div className="flex justify-between">
            <span>Email and passkey</span>
            <span className="text-subtle">Enabled</span>
          </div>
          <div className="flex justify-between">
            <span>OpenID Connect</span>
            <span className="text-subtle">{policy.oidc ? 'Configured' : 'Not configured'}</span>
          </div>
          {account.instanceAdmin && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => submit(event, 'registration')}
            >
              <label className="mr-auto" htmlFor="registration">
                Registration
              </label>
              <select
                name="mode"
                className={selectClass}
                id="registration"
                defaultValue={policy.mode}
              >
                {registrationModes.map((mode) => (
                  <option key={mode} value={mode} disabled={mode === 'oidc-only' && !policy.oidc}>
                    {{ open: 'Open', invite: 'Invite only', 'oidc-only': 'OIDC only' }[mode]}
                  </option>
                ))}
              </select>
              <Button type="submit" className={buttonClass} disabled={pending}>
                Save registration
              </Button>
            </form>
          )}
          {feedback('registration')}
        </Section>
      </fieldset>
    </Page>
  )
}
