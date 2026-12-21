import { expect, test } from 'vitest'
import { testInstance, cookies } from '../auth/test-support'
import { accountView, WorkspaceError } from './workspaces'
import { projectAction, projectView } from './projects'
import type { Command } from '../../lib/project'

async function setup() {
  const instance = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  async function person(name: string) {
    const ctx = { ...instance, headers: cookies(await instance.signup(name + '@example.org')) }
    const account = (await accountView(ctx)).account!
    const workspaceId = account.active.id
    const run = (command: Command) => projectAction(ctx, workspaceId, command)
    const view = () => projectView(ctx, { workspaceId, todos: true })
    return { ctx, account, workspaceId, run, view }
  }
  return { a: await person('alice'), b: await person('bob') }
}
const todo = { action: 'todo', fields: { title: 'Check backup' } } as const

test('todos are projectless workspace issues, can be completed and reopened, and reject foreign references', async () => {
  const { a, b } = await setup()
  const labelId = await a.run({ action: 'label', projectId: null, name: 'ops', color: '#abcdef' })
  const issueId = await a.run({
    action: 'todo',
    fields: { ...todo.fields, assigneeId: a.account.id, labelIds: [labelId] },
  })
  expect((await a.view()).todos).toMatchObject([
    {
      id: issueId,
      projectId: null,
      statusId: null,
      key: null,
      completedAt: null,
      labels: [{ name: 'ops' }],
    },
  ])
  expect((await b.view()).todos).toEqual([])
  const edit = { action: 'editTodo', issueId, fields: { done: true } } as const
  await expect(b.run(edit)).rejects.toThrow(WorkspaceError)
  await expect(projectAction(b.ctx, a.workspaceId, todo)).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...edit, fields: { assigneeId: b.account.id } })).rejects.toThrow(
    WorkspaceError,
  )
  await expect(
    b.run({ action: 'todo', fields: { ...todo.fields, labelIds: [labelId] } }),
  ).rejects.toThrow(WorkspaceError)
  await a.run(edit)
  expect((await a.view()).todos[0].completedAt).toBeInstanceOf(Date)
  await a.run({ ...edit, fields: { done: false, title: 'Review backup' } })
  expect((await a.view()).todos[0]).toMatchObject({ title: 'Review backup', completedAt: null })
})
test('moving an existing todo assigns one sequential key and the first Todo status atomically', async () => {
  const { a, b } = await setup()
  const projectId = await a.run({
    action: 'project',
    name: 'Tools',
    key: 'TO',
    effortMode: 'points',
  })
  const first = (await a.view()).statuses.find((s) => s.category === 'Todo')!
  await a.run({ action: 'status', category: 'Todo', name: 'Later', color: '#abcdef', projectId })
  const issueId = await a.run({ ...todo, fields: { ...todo.fields, effort: 'L' } })
  const move = { action: 'moveTodo', issueId, projectId } as const
  await expect(b.run(move)).rejects.toThrow(WorkspaceError)
  await expect(a.run({ ...move, issueId: await b.run(todo) })).rejects.toThrow(WorkspaceError)
  await expect(a.run(move)).rejects.toThrow('effort')
  await a.run({ action: 'editTodo', issueId, fields: { effort: '5' } })
  expect(await a.run(move)).toBe(issueId)
  await expect(a.run(move)).rejects.toThrow('Todo not found')
  await a.run({ ...move, issueId: await a.run(todo) })
  const view = await a.view()
  expect(view.todos).toEqual([])
  expect(view.issues).toMatchObject([
    { id: issueId, key: 'TO-1', statusId: first.id, effort: '5' },
    { key: 'TO-2', statusId: first.id },
  ])
})
