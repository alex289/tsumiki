import { expect, test } from 'vitest'
import { actionSchema, inviteSchema } from '../../lib/workspace'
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
