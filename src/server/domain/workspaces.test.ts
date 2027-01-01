import { expect, test } from 'vitest'
import { actionSchema, inviteSchema } from '../../lib/workspace'
import { agentGrant, apikey, connector, instanceSettings, reminder, session } from '../db/schema'
import { grants } from './grants'
import { projectAction, projectView } from './projects'
import { handleMcp } from '../mcp/handler'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, requireWorkspace, workspaceAction, WorkspaceError } from './workspaces'

test('two users share a workspace without exposing either personal workspace', async () => {
  const instance = testInstance()
  const { auth, db, signup, env } = instance
  const alice = {
    ...instance,
    headers: cookies(await signup('alice@example.org', { setupToken: env.TSUMIKI_SETUP_TOKEN })),
  }
  const personal = (await accountView(alice)).account!
  expect(personal.active.role).toBe('owner')
  const request = { action: 'invite', email: 'bob@example.org', role: 'member' } as const
  await expect(
    workspaceAction(alice, { ...request, workspaceId: personal.active.id }),
  ).rejects.toThrow(WorkspaceError)
  await workspaceAction(alice, { action: 'create', name: 'Shared' })
  const team = (await accountView(alice)).account!.active
  expect(team.personalOwnerId).toBeNull()
  const { link } = await workspaceAction(alice, { ...request, workspaceId: team.id })
  const invite = inviteSchema.parse(
    Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))),
  )
  expect((await signup('eve@example.org', invite)).status).toBe(403)
  const bob = { ...instance, headers: cookies(await signup('bob@example.org', invite)) }
  const own = (await accountView(bob)).account!
  expect(own.workspaces.map((w) => w.id)).toEqual([own.active.id])
  await expect(workspaceAction(bob, { action: 'switch', workspaceId: team.id })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(workspaceAction(alice, { action: 'accept', ...invite })).rejects.toThrow(
    WorkspaceError,
  )
  await workspaceAction(bob, { action: 'accept', ...invite })
  const shared = (await accountView(bob)).account!
  expect(shared.active.id).toBe(team.id)
  expect(shared.active.role).toBe('member')
  expect(shared.workspaces.find((w) => w.id === team.id)?.count).toBe(2)
  expect(shared.members.map((m) => m.email).sort()).toEqual([
    'alice@example.org',
    'bob@example.org',
  ])
  for (const [actor, other] of [
    [alice, own],
    [bob, personal],
  ] as const) {
    const session = await auth.api.getSession({ headers: actor.headers })
    expect(() => requireWorkspace(db, session!, other.active.id)).toThrow(WorkspaceError)
    expect(() =>
      requireWorkspace(db, {
        ...session!,
        session: { ...session!.session, activeOrganizationId: other.active.id },
      }),
    ).toThrow(WorkspaceError)
    expect((await accountView(actor)).account?.workspaces.map((w) => w.id)).not.toContain(
      other.active.id,
    )
    await expect(
      workspaceAction(actor, { action: 'switch', workspaceId: other.active.id }),
    ).rejects.toThrow(WorkspaceError)
    await expect(
      workspaceAction(actor, { ...request, workspaceId: other.active.id }),
    ).rejects.toThrow(WorkspaceError)
  }
  await expect(workspaceAction(bob, { ...request, workspaceId: team.id })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(workspaceAction(bob, { action: 'registration', mode: 'open' })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(
    workspaceAction(alice, {
      action: 'role',
      workspaceId: team.id,
      memberId: own.members[0].id,
      role: 'admin',
    }),
  ).rejects.toThrow(WorkspaceError)
  const memberId = shared.members.find((m) => m.email === own.email)!.id
  await workspaceAction(alice, { action: 'role', workspaceId: team.id, memberId, role: 'admin' })
  expect((await accountView(bob)).account?.active.role).toBe('admin')
  await workspaceAction(bob, { action: 'switch', workspaceId: own.active.id })
  expect((await accountView(bob)).account?.members).toEqual(own.members)
  await workspaceAction(bob, { action: 'profile', name: 'Robert', timeZone: 'Europe/Berlin' })
  expect((await accountView(bob)).account?.timeZone).toBe('Europe/Berlin')
  expect((await accountView(alice)).account?.timeZone).toBe('UTC')
  await workspaceAction(alice, { action: 'registration', mode: 'open' })
  expect((await signup('eve@example.org')).ok).toBe(true)
}, 15000)

test('owners and admins rename their own workspaces only', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const alice = { ...instance, headers: cookies(await instance.signup('alice@example.org')) }
  const bob = { ...instance, headers: cookies(await instance.signup('bob@example.org')) }
  const active = async (ctx: typeof alice) => (await accountView(ctx)).account!.active
  const personal = await active(alice)
  await workspaceAction(alice, { action: 'rename', workspaceId: personal.id, name: 'Home' })
  expect((await active(alice)).name).toBe('Home')
  await workspaceAction(alice, { action: 'create', name: 'Shared' })
  const { id: workspaceId } = await active(alice)
  const rename = { action: 'rename', workspaceId, name: 'Team' } as const
  await expect(workspaceAction(bob, rename)).rejects.toThrow(WorkspaceError)
  await expect(workspaceAction(bob, { ...rename, workspaceId: personal.id })).rejects.toThrow(
    WorkspaceError,
  )
  const { link } = await workspaceAction(alice, {
    action: 'invite',
    workspaceId,
    email: 'bob@example.org',
    role: 'member',
  })
  const invite = inviteSchema.parse(
    Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))),
  )
  await workspaceAction(bob, { action: 'accept', ...invite })
  await expect(workspaceAction(bob, rename)).rejects.toThrow('Only owners and admins')
  await workspaceAction(alice, rename)
  expect((await active(bob)).name).toBe('Team')
  expect(actionSchema.safeParse({ ...rename, name: ' ' }).success).toBe(false)
})

test('the registration mode has one source, the server or the settings', async () => {
  const fixed = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const alice = { ...fixed, headers: cookies(await fixed.signup('alice@example.org')) }
  await expect(workspaceAction(alice, { action: 'registration', mode: 'invite' })).rejects.toThrow(
    'TSUMIKI_REGISTRATION',
  )
  // A mode saved before the variable was set does not apply any more.
  fixed.db.insert(instanceSettings).values({ id: 1, registration: 'invite' }).run()
  expect((await accountView(alice)).policy).toMatchObject({ mode: 'open', fixed: true })

  const free = testInstance()
  const setupToken = free.env.TSUMIKI_SETUP_TOKEN
  const bob = { ...free, headers: cookies(await free.signup('bob@example.org', { setupToken })) }
  expect((await accountView(bob)).policy).toMatchObject({ mode: 'invite', fixed: false })
  await expect(workspaceAction(bob, { action: 'registration', mode: 'oidc-only' })).rejects.toThrow(
    'Configure OIDC first',
  )
  await workspaceAction(bob, { action: 'registration', mode: 'open' })
  expect((await accountView(bob)).policy.mode).toBe('open')
})

test('anonymous sessions cannot access workspace data or change settings', async () => {
  const ctx = { ...testInstance(), headers: new Headers() }
  expect((await accountView(ctx)).account).toBeNull()
  await expect(workspaceAction(ctx, { action: 'create', name: 'Private' })).rejects.toThrow(
    WorkspaceError,
  )
  expect(
    actionSchema.safeParse({ action: 'profile', name: 'User', timeZone: 'not-a-zone' }).success,
  ).toBe(false)
})

test('theme changes belong to the authenticated user across workspaces', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const alice = { ...instance, headers: cookies(await instance.signup('alice@example.org')) }
  const bob = { ...instance, headers: cookies(await instance.signup('bob@example.org')) }
  expect((await accountView(alice)).account?.theme).toBe('system')
  await workspaceAction(alice, { action: 'theme', theme: 'dark' })
  await workspaceAction(alice, { action: 'create', name: 'Shared' })
  expect((await accountView(alice)).account?.theme).toBe('dark')
  expect((await accountView(bob)).account?.theme).toBe('system')
  expect(actionSchema.safeParse({ action: 'theme', theme: 'invalid' }).success).toBe(false)
  await expect(
    workspaceAction({ ...instance, headers: new Headers() }, { action: 'theme', theme: 'light' }),
  ).rejects.toThrow(WorkspaceError)
})

test('a new invitation replaces the previous one together with its role', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const alice = { ...instance, headers: cookies(await instance.signup('alice@example.org')) }
  const bob = { ...instance, headers: cookies(await instance.signup('bob@example.org')) }
  await workspaceAction(alice, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(alice)).account!.active.id
  const invite = async (role: 'admin' | 'member') => {
    const email = 'bob@example.org'
    const { link } = await workspaceAction(alice, { action: 'invite', workspaceId, email, role })
    return inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))))
  }
  const first = await invite('admin')
  const second = await invite('member')
  await expect(workspaceAction(bob, { action: 'accept', ...first })).rejects.toThrow()
  await workspaceAction(bob, { action: 'accept', ...second })
  expect((await accountView(bob)).account?.active).toMatchObject({
    id: workspaceId,
    role: 'member',
  })
})

test('reading an account never extends the session without renewing its cookie', async () => {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const ctx = { ...instance, headers: cookies(await instance.signup('alice@example.org')) }
  const expiresAt = new Date(Math.floor(Date.now() / 1000) * 1000 + 5 * 86400000)
  ctx.db.update(session).set({ expiresAt }).run()
  await accountView(ctx)
  expect(ctx.db.select().from(session).get()?.expiresAt).toEqual(expiresAt)
  const { headers } = await ctx.auth.api.getSession({ headers: ctx.headers, returnHeaders: true })
  expect(headers.getSetCookie().join()).toContain('session_token')
  expect(ctx.db.select().from(session).get()!.expiresAt > expiresAt).toBe(true)
})

async function shared() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const person = async (name: string) => ({
    ...instance,
    headers: cookies(await instance.signup(name + '@example.org')),
  })
  const owner = await person('owner')
  await workspaceAction(owner, { action: 'create', name: 'Shared' })
  const workspaceId = (await accountView(owner)).account!.active.id
  const invite = async (actor: typeof owner, name: string, role: 'admin' | 'member') => {
    const email = name + '@example.org'
    const { link } = await workspaceAction(actor, { action: 'invite', workspaceId, email, role })
    return inviteSchema.parse(Object.fromEntries(new URLSearchParams(new URL(link!).hash.slice(1))))
  }
  const join = async (name: string, role: 'admin' | 'member') => {
    const guest = await person(name)
    await workspaceAction(guest, { action: 'accept', ...(await invite(owner, name, role)) })
    return guest
  }
  const memberId = async (name: string) =>
    (await accountView(owner)).account!.members.find((m) => m.email === name + '@example.org')!.id
  return { instance, owner, workspaceId, person, invite, join, memberId }
}

test('removing a member ends every kind of access and keeps their work', async () => {
  const { owner, workspaceId, invite, join, memberId, person } = await shared()
  const bob = await join('bob', 'admin')
  const account = (await accountView(bob)).account!
  const run = (command: Parameters<typeof projectAction>[2]) =>
    projectAction(bob, workspaceId, command)
  const projectId = await run({ action: 'project', name: 'App', key: 'APP', effortMode: 'points' })
  await run({
    action: 'todo',
    fields: {
      title: 'Kept',
      assigneeId: account.id,
      reminders: [{ kind: 'absolute', at: '2099-01-01T10:00:00.000Z' }],
    },
  })
  const { secret } = await grants(bob, {
    action: 'create',
    workspaceId,
    name: 'CI',
    scopes: ['read'],
  })
  const personal = account.workspaces.find((w) => w.personalOwnerId)!.id
  bob.db
    .insert(connector)
    .values({
      id: 'source',
      workspaceId,
      projectId,
      userId: account.id,
      provider: 'github',
      remote: 'org/repo',
      remoteId: '1',
      mapping: {},
      identities: [{ identity: 'bob', userId: account.id }],
      intervalMinutes: 5,
      createdAt: new Date(),
    })
    .run()
  const backdoor = await invite(bob, 'eve', 'admin')

  await workspaceAction(owner, { action: 'remove', workspaceId, memberId: await memberId('bob') })
  // The browser session lands in the personal workspace instead of breaking.
  const after = (await accountView(bob)).account!
  expect(after.active.id).toBe(personal)
  expect(after.workspaces.map((w) => w.id)).toEqual([personal])
  await expect(run({ action: 'todo', fields: { title: 'No' } })).rejects.toThrow(WorkspaceError)
  await expect(workspaceAction(bob, { action: 'switch', workspaceId })).rejects.toThrow(
    WorkspaceError,
  )
  const request = new Request('http://localhost:3000/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + secret },
  })
  expect((await handleMcp(request, bob)).status).toBe(401)
  for (const table of [agentGrant, apikey, reminder])
    expect(bob.db.select().from(table).all()).toEqual([])
  const eve = await person('eve')
  await expect(workspaceAction(eve, { action: 'accept', ...backdoor })).rejects.toThrow()

  const view = (await accountView(owner)).account!
  expect(view.members).toHaveLength(1)
  expect(view.invitations).toEqual([])
  expect(bob.db.select().from(connector).get()).toMatchObject({ userId: view.id, identities: [] })
  expect((await projectView(owner, { workspaceId, todos: true })).todos).toMatchObject([
    { title: 'Kept', assigneeId: account.id },
  ])
  expect((await grants(bob, { action: 'list', workspaceId: personal })).entries).toEqual([])
})

test('a removed member keeps an API key only for their other workspaces', async () => {
  const { owner, workspaceId, join, memberId } = await shared()
  const bob = await join('bob', 'member')
  const personal = (await accountView(bob)).account!.workspaces.find((w) => w.personalOwnerId)!.id
  await grants(bob, {
    action: 'create',
    workspaceId,
    workspaceIds: [workspaceId, personal],
    name: 'CI',
    scopes: ['read'],
  })
  // Another member cannot see or change it.
  const { entries } = await grants(bob, { action: 'list', workspaceId })
  expect((await grants(owner, { action: 'list', workspaceId })).entries).toEqual([])
  await expect(
    grants(owner, {
      action: 'access',
      workspaceId,
      id: entries[0].id,
      workspaceIds: [workspaceId],
    }),
  ).rejects.toThrow(WorkspaceError)

  await workspaceAction(owner, { action: 'remove', workspaceId, memberId: await memberId('bob') })
  expect((await grants(bob, { action: 'list', workspaceId: personal })).entries).toMatchObject([
    { name: 'CI', workspaces: [{ id: personal }] },
  ])
  expect(bob.db.select().from(apikey).all()).toHaveLength(1)
})

test('only managers of the workspace remove members or cancel invitations', async () => {
  const { owner, workspaceId, invite, join, memberId, person } = await shared()
  const admin = await join('admin', 'admin')
  const second = await join('second', 'admin')
  const guest = await join('guest', 'member')
  const stranger = await person('stranger')
  const pending = await invite(owner, 'new', 'member')
  const remove = async (actor: typeof owner, name: string, id = workspaceId) =>
    workspaceAction(actor, { action: 'remove', workspaceId: id, memberId: await memberId(name) })
  const cancel = (actor: typeof owner, id = workspaceId) =>
    workspaceAction(actor, { action: 'cancelInvite', ...pending, workspaceId: id })
  expect((await accountView(guest)).account?.invitations).toEqual([])
  for (const actor of [guest, stranger]) {
    await expect(remove(actor, 'admin')).rejects.toThrow(WorkspaceError)
    await expect(cancel(actor)).rejects.toThrow(WorkspaceError)
  }
  for (const name of ['owner', 'second', 'admin'])
    await expect(remove(admin, name)).rejects.toThrow(WorkspaceError)
  await expect(remove(owner, 'owner')).rejects.toThrow(WorkspaceError)
  // A manager of another workspace cannot reach these records through it.
  await workspaceAction(stranger, { action: 'create', name: 'Other' })
  const other = (await accountView(stranger)).account!.active.id
  await expect(remove(stranger, 'guest', other)).rejects.toThrow(WorkspaceError)
  await expect(cancel(stranger, other)).rejects.toThrow(WorkspaceError)
  expect((await accountView(owner)).account?.members).toHaveLength(4)

  expect((await accountView(admin)).account?.invitations).toMatchObject([
    { id: pending.invitationId, email: 'new@example.org', role: 'member' },
  ])
  await cancel(admin)
  await expect(cancel(admin)).rejects.toThrow('no longer pending')
  const late = await person('new')
  await expect(workspaceAction(late, { action: 'accept', ...pending })).rejects.toThrow()
  await remove(admin, 'guest')
  await remove(owner, 'second')
  expect((await accountView(second)).account?.workspaces).toHaveLength(1)
  expect((await accountView(owner)).account?.members).toHaveLength(2)
})
