import { Calendar } from '../components/calendar'
import { NotificationSettings } from '../components/notification-settings'
import { createFileRoute, useLoaderData, useRouter, useHydrated } from '@tanstack/react-router'
import { UserAvatar } from '../components/user-avatar'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, Copy, UserPlus, X } from 'lucide-react'
import { IconSetting } from '../components/icon-setting'
import { WorkspaceTile } from '../components/workspace-menu'
import { SettingsNav, useSettingsSection } from '../components/settings-nav'
import { TimePicker } from '../components/time-picker'
import { TimeZoneInput } from '../components/time-zone-input'
import { Kbd } from '../components/ui/kbd'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { Card, CardContent } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
import { Segments, Segment } from '../components/ui/segments'
import { updateAccount } from '../lib/account'
import { actionSchema, passkeyStatus, themes, registrationModes } from '../lib/workspace'

export const Route = createFileRoute('/settings')({ component: Settings })

const roleItems = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
]
const modeLabels = { open: 'Open', invite: 'Invite only', 'oidc-only': 'OIDC only' } as const
const modeItems = registrationModes.map((mode) => ({ value: mode, label: modeLabels[mode] }))
const buttonClass = 'h-9 gap-2 text-[13px]'

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 scroll-mt-5">
      <h2 className="mb-3 text-base font-medium">{title}</h2>
      <Card className="py-0 shadow-xs">
        <CardContent className="grid min-w-0 gap-4 p-4 sm:p-5">{children}</CardContent>
      </Card>
    </section>
  )
}

function Settings() {
  const hydrated = useHydrated()
  const section = useSettingsSection()
  const { account, policy } = useLoaderData({ from: '__root__' })
  const router = useRouter()
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ section: string; error?: string }>()
  if (!account) return null
  const { active } = account
  const workspace = account.workspaces.find((w) => w.id === active.id)!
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
    <Page title="Settings" tabs={<SettingsNav />}>
      <fieldset disabled={!hydrated} className="grid min-w-0 max-w-4xl gap-7 p-4 md:p-8">
        {section === 'Account' && (
          <>
            <Section title="Profile">
              <div className="flex items-center gap-3">
                <UserAvatar size="lg" name={account.name} image={account.image} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{account.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {account.instanceAdmin ? 'Instance administrator' : 'Account'}
                  </p>
                </div>
              </div>
              <form
                onSubmit={(event) => submit(event, 'profile')}
                className="grid items-end gap-3 lg:grid-cols-[1fr_1fr_auto]"
              >
                <div className="grid gap-1.5">
                  <Label htmlFor="name">Display name</Label>
                  <Input
                    name="name"
                    id="name"
                    required
                    maxLength={100}
                    defaultValue={account.name}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="zone">Time zone</Label>
                  <TimeZoneInput value={account.timeZone} />
                </div>
                <Button className={buttonClass} type="submit" disabled={pending}>
                  Save profile
                </Button>
              </form>
              {feedback('profile')}
              <div className="grid gap-1.5">
                <span className="flex items-center gap-2 font-medium">
                  Theme <Kbd className="font-mono">Shift D</Kbd>
                </span>
                <Segments
                  aria-label="Theme"
                  disabled={pending}
                  value={[account.theme]}
                  onValueChange={(values) => {
                    if (values[0]) void save({ action: 'theme', theme: values[0] }, 'theme')
                  }}
                >
                  {themes.map((theme) => (
                    <Segment key={theme} value={theme} className="h-8 px-4">
                      {theme[0].toUpperCase() + theme.slice(1)}
                    </Segment>
                  ))}
                </Segments>
              </div>
              {feedback('theme')}
            </Section>
            <Section title="Calendar subscription">
              <Calendar workspaceId={active.id} enabled={account.calendarEnabled} />
            </Section>
            <Section title="Login & OIDC">
              <div className="flex justify-between gap-3">
                <span>Email and passkey</span>
                <span className="shrink-0 text-subtle">{passkeyStatus(policy)}</span>
              </div>
              {policy.providers.length ? (
                policy.providers.map((provider) => (
                  <div key={provider.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{provider.name}</span>
                    <span className="shrink-0 text-subtle">OpenID Connect</span>
                  </div>
                ))
              ) : (
                <div className="flex justify-between">
                  <span>OpenID Connect</span>
                  <span className="text-subtle">Not configured</span>
                </div>
              )}
              {account.instanceAdmin && policy.fixed && (
                <div className="flex justify-between gap-3">
                  <div>
                    <p>Registration</p>
                    <p className="text-xs text-muted-foreground">
                      Set by <code className="font-mono">TSUMIKI_REGISTRATION</code> on the server.
                      Remove the variable to choose the mode here.
                    </p>
                  </div>
                  <span className="shrink-0 text-subtle">{modeLabels[policy.mode]}</span>
                </div>
              )}
              {account.instanceAdmin && !policy.fixed && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(event) => submit(event, 'registration')}
                >
                  <Label className="mr-auto font-normal" htmlFor="registration">
                    Registration
                  </Label>
                  <Select name="mode" defaultValue={policy.mode} items={modeItems}>
                    <SelectTrigger id="registration" className="w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {modeItems.map((item) => (
                        <SelectItem
                          key={item.value}
                          value={item.value}
                          disabled={item.value === 'oidc-only' && !policy.providers.length}
                        >
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="submit" className={buttonClass} disabled={pending}>
                    Save registration
                  </Button>
                </form>
              )}
              {feedback('registration')}
            </Section>
          </>
        )}
        {section === 'Notifications' && (
          <>
            <Section title="Default reminders" id="reminders">
              <p className="text-sm text-subtle">
                Leave a field empty to turn off automatic reminders. New deadlines use your profile
                time zone.
              </p>
              <form
                className="grid items-end gap-3 lg:grid-cols-[1fr_1fr_auto]"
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
                <div className="grid gap-1.5">
                  <Label htmlFor="default-minutes">Minutes before timed deadlines</Label>
                  <Input
                    type="number"
                    min={0}
                    id="default-minutes"
                    placeholder="Off"
                    name="minutes"
                    defaultValue={account.defaults.timedMinutes ?? ''}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="default-time">Time on all-day deadlines</Label>
                  <TimePicker
                    id="default-time"
                    label="Time on all-day deadlines"
                    name="time"
                    defaultValue={account.defaults.allDayTime ?? ''}
                  />
                </div>
                <Button className={buttonClass} type="submit" disabled={pending}>
                  Save reminders
                </Button>
              </form>
              {feedback('defaults')}
            </Section>
            <Section title="Notifications" id="notifications">
              <NotificationSettings workspaceId={active.id} userId={account.id} />
            </Section>
          </>
        )}
        {section === 'Workspace' && (
          <>
            {active.role !== 'member' && (
              <Section title="General">
                <form
                  key={active.name}
                  onSubmit={(event) => submit(event, 'rename')}
                  className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="rename-workspace">Workspace name</Label>
                    <Input
                      id="rename-workspace"
                      name="name"
                      required
                      maxLength={100}
                      defaultValue={active.name}
                    />
                  </div>
                  <Button className={buttonClass} type="submit" disabled={pending}>
                    Rename workspace
                  </Button>
                </form>
                {feedback('rename')}
                <IconSetting
                  key={active.id}
                  label="Workspace icon"
                  workspaceId={active.id}
                  icon={workspace.icon}
                  saved={() => router.invalidate()}
                >
                  <WorkspaceTile workspace={workspace} image={account.image} />
                </IconSetting>
              </Section>
            )}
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
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar name={person.name} image={person.image} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{person.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{person.email}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {active.role === 'owner' && person.role !== 'owner' ? (
                        <Select
                          disabled={pending}
                          value={person.role}
                          items={roleItems}
                          onValueChange={(value) => {
                            if (value)
                              void save(
                                {
                                  action: 'role',
                                  role: value,
                                  workspaceId: active.id,
                                  memberId: person.id,
                                },
                                'role',
                              )
                          }}
                        >
                          <SelectTrigger aria-label={'Role for ' + person.email} className="w-28">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roleItems.map((r) => (
                              <SelectItem key={r.value} value={r.value}>
                                {r.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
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
                    <div className="grid flex-1 gap-1.5">
                      <Label htmlFor="recipient">Invite by email address</Label>
                      <Input
                        id="recipient"
                        required
                        name="email"
                        type="email"
                        placeholder="name@example.com"
                      />
                    </div>
                    <Select name="role" defaultValue="member" items={roleItems}>
                      <SelectTrigger aria-label="Invitation role" className="w-28">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {roleItems.map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button type="submit" disabled={pending} className={buttonClass}>
                      <UserPlus />
                      Create invite link
                    </Button>
                  </form>
                  {link ? (
                    <div className="grid gap-2">
                      <Label htmlFor="invite-link" className="text-[13px] font-normal text-subtle">
                        Share this link privately with the invited person.
                      </Label>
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
          </>
        )}
      </fieldset>
    </Page>
  )
}
