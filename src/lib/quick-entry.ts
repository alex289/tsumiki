import { priorities } from './project'
import { quickDate } from './quick-date'

export type EntryContext = {
  projects: { id: string; key: string; name: string }[]
  members: { userId: string; name: string }[]
  userId: string
  zone: string
}
const slug = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-')

function findProject(value: string, { projects }: EntryContext) {
  return (
    projects.find((p) => p.key.toLowerCase() === value) ??
    projects.find((p) => slug(p.name) === value)
  )
}
function findMember(value: string, { members, userId }: EntryContext) {
  if (value === 'me') return userId
  const exact = members.find((m) => slug(m.name) === value)
  const first = members.filter((m) => slug(m.name).split('-')[0] === value)
  return exact?.userId ?? (first.length === 1 ? first[0].userId : undefined)
}

// Unknown tokens such as "#123" stay in the title.
export function parseEntry(input: string, context: EntryContext, keepDate = false) {
  let projectId: string | undefined
  let assigneeId: string | undefined
  let priority: (typeof priorities)[number] | undefined
  const rest = input
    .split(/\s+/)
    .filter((word) => {
      const value = word.slice(1).toLowerCase()
      if (!value) return true
      if (word[0] === '#') {
        const match = findProject(value, context)
        if (match) projectId = match.id
        return !match
      }
      if (word[0] === '@') {
        const match = findMember(value, context)
        if (match) assigneeId = match
        return !match
      }
      if (word[0] === '!') {
        const match = priorities.find((p) => p.toLowerCase() === value)
        if (match) priority = match
        return !match
      }
      return true
    })
    .join(' ')
    .trim()
  const date = keepDate ? null : quickDate(rest, context.zone)
  return {
    title: date?.title ?? rest,
    dueDate: date?.dueDate ?? null,
    dueAt: date?.dueAt ?? null,
    projectId,
    assigneeId,
    priority,
  }
}
export type Entry = ReturnType<typeof parseEntry>

export function suggestTokens(input: string, context: EntryContext) {
  const match = /(?:^|\s)([#@!])(\S*)$/.exec(input)
  if (!match) return []
  const [, sign, typed] = match
  const values =
    sign === '#'
      ? context.projects.map((p) => slug(p.name))
      : sign === '@'
        ? [
            'me',
            ...context.members.filter((m) => m.userId !== context.userId).map((m) => slug(m.name)),
          ]
        : priorities.slice(1).map((p) => p.toLowerCase())
  const value = typed.toLowerCase()
  const self = context.members.find((m) => m.userId === context.userId)
  return values.includes(value)
    ? []
    : values
        // Your own name leads to the shorter "@me".
        .filter(
          (v) => v.startsWith(value) || (v === 'me' && self && slug(self.name).startsWith(value)),
        )
        .slice(0, 6)
        .map((v) => sign + v)
}
export function completeToken(input: string, token: string) {
  return input.replace(/[#@!]\S*$/, () => token + ' ')
}
