import SQLite from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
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

test('upgrading a populated M5 inbox retains read state, grouping defaults and delivery keys', ({
  onTestFinished,
}) => {
  const db = new SQLite(':memory:')
  onTestFinished(() => {
    db.close()
  })
  const folder = 'src/server/db/migrations'
  const migrations = readdirSync(folder).sort()
  // M5 ended right before the OAuth provider, the 18th migration.
  const cut = migrations.indexOf('20261221140149_oauth_provider')
  expect(cut).toBe(17)
  const apply = (names: string[]) =>
    db.transaction(() => {
      for (const name of names) db.exec(readFileSync(join(folder, name, 'migration.sql'), 'utf8'))
    })()
  apply(migrations.slice(0, cut))
  db.exec(`
 INSERT INTO user(id,name,email,created_at,updated_at) VALUES('u','Tester','test@example.org',1,1);
 INSERT INTO organization(id,name,slug,created_at) VALUES('w','Shared','shared',1);
 INSERT INTO issue(id,workspace_id,title,body,priority,rank,created_by,created_at,updated_at) VALUES('i','w','Ship','','None','a0','u',1,1);
 INSERT INTO notification(id,workspace_id,issue_id,user_id,kind,delivery_key,created_at,read_at) VALUES('n','w','i','u','reminder','r',1,2);`)
  apply(migrations.slice(cut))
  expect(
    db.prepare("SELECT * FROM notification WHERE workspace_id='w' AND user_id='u'").get(),
  ).toMatchObject({ id: 'n', delivery_key: 'r', read_at: 2, inbox: 1, count: 1 })
  expect(db.pragma('foreign_key_check')).toEqual([])
})

test('upgrading keeps agent access to the workspace of each grant', ({ onTestFinished }) => {
  const db = new SQLite(':memory:')
  onTestFinished(() => {
    db.close()
  })
  const folder = 'src/server/db/migrations'
  const migrations = readdirSync(folder).sort()
  const cut = migrations.findIndex((name) => name.endsWith('_agent_grant_workspaces'))
  expect(cut).toBeGreaterThan(0)
  const apply = (names: string[]) => {
    for (const name of names) db.exec(readFileSync(join(folder, name, 'migration.sql'), 'utf8'))
  }
  apply(migrations.slice(0, cut))
  db.exec(`
 INSERT INTO user(id,name,email,created_at,updated_at) VALUES('u','Tester','test@example.org',1,1);
 INSERT INTO organization(id,name,slug,created_at) VALUES('w','Shared','shared',1);
 INSERT INTO agent_grant(id,workspace_id,user_id,source,credential_id,name,scopes,created_at) VALUES('g','w','u','mcp','c','Agent','["read"]',1);`)
  apply(migrations.slice(cut))
  expect(db.prepare('SELECT * FROM agent_grant_workspace').all()).toEqual([
    { workspace_id: 'w', grant_id: 'g' },
  ])
})
