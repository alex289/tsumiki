import { createHash, randomBytes } from 'node:crypto'
import { and, eq, isNull, isNotNull, or, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../auth/registration'
import { issue, status, user } from '../db/schema'
import { type Context, access, accessibleIds } from './workspaces'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export async function calendarLink(ctx: Context, workspaceId: string, action: 'create' | 'revoke') {
  const { actor } = await access(ctx, workspaceId)
  const token = action === 'create' ? randomBytes(32).toString('hex') : null
  ctx.db
    .update(user)
    .set({ calendarHash: token ? digest(token) : null })
    .where(eq(user.id, actor))
    .run()
  if (!token) return null
  const url = new URL('/api/calendar.ics', ctx.env.TSUMIKI_URL)
  url.searchParams.set('token', token)
  return url.href
}

function stamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
}
function escapeText(text: string) {
  return text.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
}
// RFC 5545 limits content lines to 75 UTF-8 octets, including continuation spaces.
function fold(line: string) {
  let length = 0,
    output = ''
  for (const char of line) {
    const bytes = Buffer.byteLength(char)
    if (length + bytes > 75) {
      output += '\r\n '
      length = 1
    }
    output += char
    length += bytes
  }
  return output
}
export function readCalendar(db: Database, raw: unknown) {
  const parsed = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .safeParse(raw)
  if (!parsed.success) return null
  const owner = db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.calendarHash, digest(parsed.data)))
    .get()
  if (!owner) return null
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tsumiki//Deadlines//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Tsumiki',
  ]
  for (const workspaceId of accessibleIds(db, owner.id)) {
    const items = db
      .select({
        id: issue.id,
        title: issue.title,
        key: issue.key,
        dueDate: issue.dueDate,
        dueAt: issue.dueAt,
        updatedAt: issue.updatedAt,
      })
      .from(issue)
      .leftJoin(
        status,
        and(
          eq(status.workspaceId, workspaceId),
          eq(status.projectId, issue.projectId),
          eq(status.id, issue.statusId),
        ),
      )
      .where(
        and(
          eq(issue.workspaceId, workspaceId),
          isNull(issue.completedAt),
          or(isNotNull(issue.dueAt), isNotNull(issue.dueDate)),
          or(isNull(issue.projectId), notInArray(status.category, ['Done', 'Cancelled'])),
        ),
      )
      .orderBy(issue.id)
      .all()
    for (const item of items) {
      lines.push(
        'BEGIN:VEVENT',
        'UID:' + item.id + '@tsumiki',
        'DTSTAMP:' + stamp(item.updatedAt),
        item.dueAt
          ? 'DTSTART:' + stamp(item.dueAt)
          : 'DTSTART;VALUE=DATE:' + item.dueDate!.replaceAll('-', ''),
        'SUMMARY:' + escapeText((item.key ? item.key + ' ' : '') + item.title),
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      )
    }
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
