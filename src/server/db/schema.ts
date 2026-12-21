import { sql } from 'drizzle-orm'
import { check, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { registrationModes } from '../env.ts'

// Instance-wide registration override. Workspace content lives in separate tables.
export const instanceSettings = sqliteTable(
  'instance_settings',
  {
    id: integer('id').primaryKey(),
    registration: text('registration', { enum: registrationModes }).notNull(),
  },
  (table) => [check('singleton', sql`${table.id} = 1`)],
)
