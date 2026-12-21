import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import SQLite from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readEnv } from '../env.ts'
import * as schema from './schema.ts'

export function openDatabase(directory: string) {
  mkdirSync(directory, { recursive: true })
  const sqlite = new SQLite(join(directory, 'tsumiki.sqlite'))
  try {
    sqlite.pragma('journal_mode = WAL')
    sqlite.pragma('foreign_keys = ON')
    const database = drizzle(sqlite, { schema })
    migrate(database, { migrationsFolder: 'src/server/db/migrations' })
    return database
  } catch (error) {
    sqlite.close()
    throw error
  }
}

let database: ReturnType<typeof openDatabase> | undefined
export function getDatabase() {
  return (database ??= openDatabase(readEnv().TSUMIKI_DATA_DIR))
}
