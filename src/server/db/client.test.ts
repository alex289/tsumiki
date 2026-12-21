import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { openDatabase } from './client'
import { instanceSettings } from './schema'

test('startup migrates a fresh database and preserves data across restarts', ({
  onTestFinished,
}) => {
  const directory = mkdtempSync(join(tmpdir(), 'tsumiki-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const db = openDatabase(directory)
  try {
    expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1)
    db.insert(instanceSettings).values({ id: 1, registration: 'invite' }).run()
  } finally {
    db.$client.close()
  }
  const reopened = openDatabase(directory)
  try {
    expect(reopened.select().from(instanceSettings).all()).toEqual([
      { id: 1, registration: 'invite' },
    ])
  } finally {
    reopened.$client.close()
  }
})
