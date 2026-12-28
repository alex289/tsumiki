import { titleKey } from './docs'
import { proseBrackets } from './prose'
import { targetKey, type WikiTarget } from './wiki'

export type Suggestion = { id: string; insert: string } & (
  | { kind: 'person'; name: string; email: string }
  | { kind: 'target'; target: WikiTarget }
)
type Sources = {
  targets: WikiTarget[]
  members: { userId: string; name: string; email: string }[]
  // Its issues come before those of other projects.
  projectId?: string
}
// More than anyone scrolls through. Typing narrows the list down.
const limit = 50

// What fits the "[[", "@" or "#" in front of the cursor, and the text that a choice replaces.
export function suggest(text: string, at: number, sources: Sources) {
  const line = text.lastIndexOf('\n', at - 1) + 1
  const before = text.slice(line, at)
  for (const [pattern, find] of triggers) {
    const match = pattern.exec(before)
    if (!match) continue
    // A lone "#" at the start of a line usually becomes a heading.
    if (match[0] === '#' && !match.index) continue
    const options = find(titleKey(match[1]), sources).slice(0, limit)
    const from = line + match.index
    if (!options.length || !linkable(text, from, at)) continue
    // What the choice brings along may already follow the cursor.
    const [behind] = (match[0][0] === '[' ? /^\]{0,2}/ : match[0][0] === '@' ? /^ ?/ : /^/).exec(
      text.slice(at, at + 2),
    )!
    return { from, to: at + behind.length, options }
  }
  return null
}

const triggers: [RegExp, (query: string, sources: Sources) => Suggestion[]][] = [
  [/\[\[([^\]\r\n[]*)$/, findTargets],
  // Names contain spaces, email addresses a second "@".
  [/(?<![\p{L}\p{N}_])@((?!\s)(?:[^@]|(?<=[\p{L}\p{N}_])@)*)$/u, findMembers],
  [
    /(?<![^\s(])#([^\s#]*)$/,
    (query, sources) =>
      findTargets(query, {
        ...sources,
        targets: sources.targets.filter((target) => target.kind === 'issue'),
      }),
  ],
]

function findTargets(query: string, { targets, projectId }: Sources): Suggestion[] {
  const found = targets.flatMap((target) => {
    const key = titleKey(targetKey(target))
    const title = titleKey(target.title)
    if (!(key + ' ' + title).includes(query)) return []
    // "42" means the issue with this number before titles that contain it.
    const exact = key === query || (target.kind === 'issue' && key.endsWith('-' + query))
    const rank = exact ? 0 : key.startsWith(query) || title.startsWith(query) ? 1 : 2
    return [{ target, order: rank * 2 + Number(target.projectId !== projectId) }]
  })
  return found
    .sort((a, b) => a.order - b.order)
    .map(({ target }) => ({
      kind: 'target',
      id: target.id,
      target,
      insert: '[[' + targetKey(target) + ']]',
    }))
}

function findMembers(query: string, { members }: Sources): Suggestion[] {
  const names = members.map((m) => titleKey(m.name))
  return members.flatMap(({ userId: id, name, email }, i) => {
    // Notifications ignore a name that several members share.
    const handle = names.filter((n) => n === names[i]).length > 1 ? email : name
    const matches = [names[i], titleKey(email)].some((v) => (' ' + v).includes(' ' + query))
    // Enter has to start a new line once the name is complete.
    if (!matches || titleKey(handle) === query) return []
    return [{ kind: 'person', id, name, email, insert: '@' + handle + ' ' }]
  })
}

// Code and the text of a real link stay as they are, so nothing is suggested there.
function linkable(text: string, from: number, at: number) {
  const plain = proseBrackets(text.slice(0, from) + '[[x]]' + text.slice(at))
  return !!(plain[from] && plain[from + 1])
}
