import { expect, test } from 'vitest'
import { mappedStatus, SyncError } from './interface'

test('mapping resolves a category to the first status in project order', () => {
  const statuses = [
    { id: 'review', name: 'Review', category: 'In Progress', position: 3 },
    { id: 'active', name: 'In Progress', category: 'In Progress', position: 2 },
  ]
  const mapping = { Active: 'In Progress', Closed: 'Done' } as const
  expect(mappedStatus(mapping, 'Active', statuses)).toBe('active')
  for (const name of ['Closed', 'Unknown', 'constructor'])
    expect(() => mappedStatus(mapping, name, statuses)).toThrow(SyncError)
})

test('a source status wins over the state mapping and prefers the column with its name', () => {
  const statuses = [
    { id: 'backlog', name: 'Backlog', category: 'Backlog', position: 0 },
    { id: 'active', name: 'Doing', category: 'In Progress', position: 1 },
    { id: 'review', name: 'Review', category: 'In Progress', position: 2 },
  ]
  const column = (name: string) =>
    mappedStatus({ open: 'Backlog' }, 'open', statuses, { name, category: 'In Progress' })
  expect(column('In progress')).toBe('active')
  expect(column('In review')).toBe('review')
  expect(mappedStatus({ open: 'Backlog' }, 'open', statuses)).toBe('backlog')
})
