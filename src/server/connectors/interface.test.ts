import { expect, test } from 'vitest'
import { mappedStatus, SyncError } from './interface'

test('mapping resolves a category to the first status in project order', () => {
  const statuses = [
    { id: 'review', category: 'In Progress', position: 3 },
    { id: 'active', category: 'In Progress', position: 2 },
  ]
  const mapping = { Active: 'In Progress', Closed: 'Done' } as const
  expect(mappedStatus(mapping, 'Active', statuses)).toBe('active')
  for (const name of ['Closed', 'Unknown', 'constructor'])
    expect(() => mappedStatus(mapping, name, statuses)).toThrow(SyncError)
})
