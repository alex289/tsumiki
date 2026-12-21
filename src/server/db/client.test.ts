import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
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

test('online backup captures WAL writes and restore refuses existing or invalid data', ({
  onTestFinished,
}) => {
  const temporary = mkdtempSync(join(tmpdir(), 'tsumiki-backup-'))
  onTestFinished(() => rmSync(temporary, { recursive: true, force: true }))
  const source = join(temporary, 'source')
  const target = join(temporary, 'target')
  mkdirSync(target)
  const run = (directory: string, action: string, input?: Buffer) =>
    spawnSync(process.execPath, ['scripts/database.mjs', action], {
      input,
      env: { TSUMIKI_DATA_DIR: directory },
      maxBuffer: 10_000_000,
    })
  const db = openDatabase(source)
  onTestFinished(() => {
    db.$client.close()
  })
  db.insert(instanceSettings).values({ id: 1, registration: 'open' }).run()
  const backup = run(source, 'backup')
  expect(backup.status, backup.stderr.toString()).toBe(0)
  expect(run(target, 'restore', Buffer.from('bad copy')).status).not.toBe(0)
  const restored = run(target, 'restore', backup.stdout)
  expect(restored.status, restored.stderr.toString()).toBe(0)
  expect(run(target, 'restore', backup.stdout).stderr.toString()).toContain('empty data volume')
  const copy = openDatabase(target)
  try {
    expect(copy.select().from(instanceSettings).get()?.registration).toBe('open')
  } finally {
    copy.$client.close()
  }
})
