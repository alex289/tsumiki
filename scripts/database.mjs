import {
  createReadStream,
  createWriteStream,
  existsSync,
  linkSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import SQLite from 'better-sqlite3'

const operation = process.argv[2]
const directory = process.env.TSUMIKI_DATA_DIR
if (!directory || !['backup', 'restore'].includes(operation))
  throw new Error('Set TSUMIKI_DATA_DIR and choose backup or restore.')
const database = join(directory, 'tsumiki.sqlite')
const temporary = mkdtempSync(join(directory, '.snapshot-'))
const snapshot = join(temporary, 'snapshot.sqlite')

function verify() {
  const copy = new SQLite(snapshot, { readonly: true })
  try {
    if (copy.pragma('quick_check', { simple: true }) !== 'ok')
      throw new Error('Database check failed.')
    copy.prepare('SELECT id FROM __drizzle_migrations LIMIT 1').get()
  } finally {
    copy.close()
  }
}

try {
  if (operation === 'backup') {
    if (process.stdout.isTTY) throw new Error('Redirect the backup to a file.')
    const source = new SQLite(database, { readonly: true })
    try {
      await source.backup(snapshot)
    } finally {
      source.close()
    }
    verify()
    await pipeline(createReadStream(snapshot), process.stdout)
  } else {
    if (['', '-wal', '-shm', '-journal'].some((suffix) => existsSync(database + suffix)))
      throw new Error('Restore requires an empty data volume.')
    await pipeline(process.stdin, createWriteStream(snapshot, { flags: 'wx', mode: 0o600 }))
    verify()
    // Publish only the validated file, atomically and without replacing an existing database.
    linkSync(snapshot, database)
  }
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
