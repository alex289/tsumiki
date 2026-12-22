// Finds the square brackets that are ordinary text, as opposed to code, HTML or a real link.
//
// The Markdown parser would answer this too, but hostile text can keep it busy for minutes, and
// links are indexed on the only server thread. This follows CommonMark's block and inline rules
// just far enough to place brackets, and takes linear time for any input.

type Container = { indent: number } | 'quote'
type Range = [from: number, to: number]
type Leaf = { fence: string } | { until: RegExp | null }

const maxDepth = 32
const thematic = /^([-*_])[ \t]*(?:\1[ \t]*){2,}\r?$/
const heading = /^#{1,6}(?=[ \t\r]|$)/
const fenceStart = /^(?:(`{3,})[^`]*|(~{3,}).*)$/
const tableRule = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?\r?$/
const definition = /^\[((?:[^[\]\\]|\\.){1,999})\]:[ \t]*\S/
const footnote = /\[\^[^\]\s]{1,999}\]:/y
const marker = /(?:[-+*]|(\d{1,9})[.)])(?=[ \t\r\n]|$)/y
const blockTag =
  /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s>]|\/>|$)/i
const attribute = String.raw`\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`
const tag = new RegExp(
  String.raw`<(?:[a-z][a-z\d-]*(?:${attribute})*\s*\/?|\/[a-z][a-z\d-]*\s*)>`,
  'iy',
)
const autolink = /<(?:[a-z][a-z\d+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/iy

const label = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()

function htmlEnd(line: string, inParagraph: boolean): Leaf | null {
  if (line[0] !== '<') return null
  if (/^<(?:script|pre|style|textarea)(?=[\s>]|$)/i.test(line))
    return { until: /<\/(?:script|pre|style|textarea)>/i }
  if (line.startsWith('<!--')) return { until: /-->/ }
  if (line.startsWith('<?')) return { until: /\?>/ }
  if (line.startsWith('<![CDATA[')) return { until: /\]\]>/ }
  if (/^<![a-z]/i.test(line)) return { until: />/ }
  if (blockTag.test(line)) return { until: null }
  tag.lastIndex = 0
  if (!inParagraph && tag.test(line) && !line.slice(tag.lastIndex).trim()) return { until: null }
  return null
}

// Splits the source into the runs that are parsed for inline syntax, without container prefixes.
function paragraphs(body: string) {
  const found: Range[][] = []
  const definitions = new Set<string>()
  const containers: Container[] = []
  let open: Range[] = []
  let leaf: Leaf | null = null
  let table = false
  let pos = 0
  let col = 0
  // Columns of a tab that a container has not used up.
  let pad = 0
  let end = 0

  function close() {
    if (open.length) found.push(open)
    open = []
    table = false
  }
  function space() {
    let next = pos
    let width = pad
    for (; next < end; next++) {
      const char = body[next]
      if (char === '\t') width += 4 - ((col + width) % 4)
      else if (char === ' ') width++
      else if (char !== '\r') break
    }
    return { next, width, blank: next >= end }
  }
  function take(columns: number) {
    while (columns > 0) {
      if (pad) pad--
      else if (body[pos] === '\t') {
        pad = 3 - (col % 4)
        pos++
      } else pos++
      col++
      columns--
    }
  }
  function moveTo(next: number, width: number) {
    pos = next
    col += width
    pad = 0
  }
  function quote() {
    const { next, width } = space()
    if (width > 3 || body[next] !== '>') return false
    moveTo(next + 1, width + 1)
    if (space().width) take(1)
    return true
  }
  const startsBlock = (line: string) =>
    thematic.test(line) || heading.test(line) || fenceStart.test(line) || !!htmlEnd(line, true)

  for (let start = 0; start < body.length; start = end + 1) {
    end = body.indexOf('\n', start)
    if (end < 0) end = body.length
    pos = start
    col = pad = 0

    let matched = 0
    for (const container of containers) {
      if (container === 'quote') {
        if (!quote()) break
      } else {
        const { width, blank } = space()
        if (!blank && width < container.indent) break
        if (!blank) take(container.indent)
      }
      matched++
    }
    const whole = matched === containers.length
    if (leaf && !whole) leaf = null
    if (leaf) {
      const { next, width, blank } = space()
      const line = body.slice(next, end)
      if ('fence' in leaf) {
        const run = leaf.fence[0] === '~' ? /^~+/ : /^`+/
        const ticks = width < 4 ? line.match(run)?.[0] : undefined
        if (ticks && ticks.length >= leaf.fence.length && !line.slice(ticks.length).trim())
          leaf = null
      } else if (leaf.until ? leaf.until.test(line) : blank) leaf = null
      continue
    }

    let opened = false
    function push(container: Container) {
      if (!opened) {
        containers.length = matched
        close()
      }
      opened = true
      containers.push(container)
    }
    while ((opened ? containers.length : matched) < maxDepth) {
      const { next, width, blank } = space()
      if (width > 3 || blank) break
      if (body[next] === '>') {
        push('quote')
        quote()
        continue
      }
      const interrupts = whole && !opened && open.length > 0
      footnote.lastIndex = next
      if (body[next] === '[' && !interrupts && footnote.test(body) && footnote.lastIndex <= end) {
        push({ indent: 4 })
        moveTo(footnote.lastIndex, width + footnote.lastIndex - next)
        moveTo(space().next, space().width)
        continue
      }
      marker.lastIndex = next
      const match = marker.exec(body)
      if (!match || thematic.test(body.slice(next, end))) break
      const size = width + match[0].length
      const before = { pos, col, pad }
      moveTo(next + match[0].length, size)
      const rest = space()
      if (interrupts && (rest.blank || (match[1] !== undefined && Number(match[1]) !== 1))) {
        ;({ pos, col, pad } = before)
        break
      }
      const gap = rest.blank || rest.width > 4 ? 1 : rest.width
      push({ indent: size + gap })
      if (!rest.blank) take(gap)
    }

    const { next, width, blank } = space()
    if (blank) {
      if (!opened && !whole) containers.length = matched
      close()
      continue
    }
    const line = body.slice(next, end)
    if (!opened && !whole) {
      // A paragraph may continue without repeating the prefix of its container.
      if (open.length && !table && (width > 3 || !startsBlock(line))) {
        open.push([next, end])
        continue
      }
      containers.length = matched
      close()
    }
    if (width > 3) {
      if (table) close()
      if (open.length) open.push([next, end])
      continue
    }
    const fence = line.match(fenceStart)
    if (fence) {
      close()
      leaf = { fence: fence[1] ?? fence[2] }
      continue
    }
    const html = htmlEnd(line, open.length > 0 && !table)
    if (html) {
      close()
      if (!('until' in html) || !html.until?.test(line)) leaf = html
      continue
    }
    if (open.length && /^(?:=+|-+)[ \t\r]*$/.test(line)) {
      close()
      continue
    }
    if (thematic.test(line)) {
      close()
      continue
    }
    if (heading.test(line)) {
      close()
      found.push([[next, end]])
      continue
    }
    const header = open.at(-1)
    if (
      header &&
      !table &&
      tableRule.test(line) &&
      /[|:]/.test(line) &&
      columns(body, header) === columns(body, [next, end])
    ) {
      open.pop()
      close()
      found.push(...cells(body, header))
      table = true
      // Marks the table as open, so that indented rows still belong to it.
      open = [[end, end]]
      continue
    }
    if (table) {
      found.push(...cells(body, [next, end]))
      continue
    }
    const defined = open.length ? null : line.match(definition)
    if (defined) definitions.add(label(defined[1]))
    else open.push([next, end])
  }
  close()
  return { found, definitions }
}

const columns = (body: string, range: Range) =>
  cells(body, range).filter(
    ([[from, to]], i, all) => (i > 0 && i < all.length - 1) || body.slice(from, to).trim(),
  ).length

function cells(body: string, [from, to]: Range) {
  const result: Range[][] = []
  let start = from
  for (let i = from; i <= to; i++) {
    if (body[i] === '\\') i++
    else if (i === to || body[i] === '|') {
      result.push([[start, i]])
      start = i + 1
    }
  }
  if (start < to) result.push([[start, to]])
  return result
}

// The end of a link destination and title that start with the parenthesis at this index.
function resourceEnd(text: string, start: number) {
  const blank = /\s*/y
  const skip = (at: number) => {
    blank.lastIndex = at
    blank.test(text)
    return blank.lastIndex
  }
  let i = skip(start + 1)
  if (text[i] === '<') {
    const target = /<(?:[^<>\n\\]|\\.)*>/y
    target.lastIndex = i
    if (!target.test(text)) return -1
    i = target.lastIndex
  } else {
    let depth = 0
    for (; i < text.length && !/\s/.test(text[i]); i++) {
      if (text[i] === '\\') i++
      else if (text[i] === '(') {
        if (++depth > 32) return -1
      } else if (text[i] === ')' && depth-- === 0) break
    }
    if (depth > 0) return -1
  }
  const after = skip(i)
  if (after > i) {
    const title = /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\((?:[^()\\]|\\[\s\S])*\)/y
    title.lastIndex = after
    if (title.test(text)) i = skip(title.lastIndex)
    else i = after
  }
  return text[i] === ')' ? i + 1 : -1
}

export function proseBrackets(body: string) {
  const plain = new Uint8Array(body.length + 1)
  // Start and end of each link. A running total tells whether a position is inside any.
  const links = new Int32Array(body.length + 2)
  const { found, definitions } = paragraphs(body)
  for (const ranges of found) {
    const text = ranges.map(([from, to]) => body.slice(from, to)).join('\n')
    if (!text.includes('[')) continue
    let part = 0
    let offset = 0
    // Positions are only requested in ascending order.
    function source(i: number) {
      while (part < ranges.length - 1 && i > offset + ranges[part][1] - ranges[part][0])
        offset += ranges[part][1] - ranges[part++][0] + 1
      return ranges[part][0] + i - offset
    }
    const ticks = new Map<number, number[]>()
    for (const { 0: run, index } of text.matchAll(/`+/g)) {
      const same = ticks.get(run.length)
      if (same) same.push(index)
      else ticks.set(run.length, [index])
    }
    for (const same of ticks.values()) same.reverse()
    const commentEnd = text.lastIndexOf('-->')
    const stack: { from: number; at: number; image: boolean }[] = []
    // Links cannot contain links, so openers below this height no longer count.
    let inactive = 0
    const token = /\\[\s\S]|`+|<|!?\[|\]|https?:\/\/|www\./gi
    for (let match = token.exec(text); match; match = token.exec(text)) {
      const { 0: value, index: i } = match
      if (value[0] === '\\') continue
      if (value[0] === '`') {
        const same = ticks.get(value.length)
        while (same?.length && same[same.length - 1] <= i) same.pop()
        const closing = same?.pop()
        if (closing !== undefined) token.lastIndex = closing + value.length
      } else if (value === '<') {
        if (text.startsWith('<!--', i)) {
          if (commentEnd > i) token.lastIndex = text.indexOf('-->', i) + 3
          continue
        }
        for (const pattern of [tag, autolink]) {
          pattern.lastIndex = i
          if (!pattern.test(text)) continue
          token.lastIndex = pattern.lastIndex
          break
        }
      } else if (value.endsWith('[')) {
        const image = value.length > 1
        const at = i + value.length - 1
        plain[source(at)] = 1
        stack.push({ from: at, at: source(at), image })
      } else if (value === ']') {
        const at = source(i)
        plain[at] = 1
        const opener = stack.pop()
        if (!opener) continue
        const active = opener.image || stack.length >= inactive
        inactive = Math.min(inactive, stack.length)
        if (!active) continue
        let end = text[i + 1] === '(' ? resourceEnd(text, i + 1) : -1
        if (end < 0 && definitions.size) {
          const reference = /\[((?:[^[\]\\]|\\.){0,999})\]/y
          reference.lastIndex = i + 1
          const own = i - opener.from < 1000 ? text.slice(opener.from + 1, i) : ''
          const explicit = reference.exec(text)
          if (explicit && definitions.has(label(explicit[1] || own))) end = reference.lastIndex
          else if (!explicit && definitions.has(label(own))) end = i + 1
        }
        if (end < 0) continue
        links[opener.at]++
        links[source(end - 1) + 1]--
        token.lastIndex = end
        if (!opener.image) inactive = stack.length
      } else if (!stack.length && (i === 0 || /[\s*_~(]/.test(text[i - 1]))) {
        // A bare address runs up to the next space, including any brackets.
        const rest = /[^\s<]*/y
        rest.lastIndex = i
        rest.test(text)
        token.lastIndex = Math.max(rest.lastIndex, token.lastIndex)
      }
    }
  }
  let depth = 0
  for (let i = 0; i < body.length; i++) {
    depth += links[i]
    if (depth > 0) plain[i] = 0
  }
  return plain
}
