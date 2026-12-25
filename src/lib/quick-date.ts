import { parse as parseEnglish } from 'chrono-node/en'
import { parse as parseGerman } from 'chrono-node/de'
import { instant, local } from './dates'

// Parse in the profile's wall clock, then resolve the target day's offset separately.
export function quickDate(line: string, zone: string, now = new Date()) {
  // An email address, also in a mention, can contain something like "14d". Same length as before, so
  // that positions still fit.
  const input = line.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, (address) => '_'.repeat(address.length))
  const clock = local(now, zone)
  const reference = { instant: now, timezone: clock.offsetNanoseconds / 60e9 }
  const options = { forwardDate: true }
  const german =
    /(?:^|\s)((?:heute|morgen|übermorgen|mo|di|mi|do|fr|sa|so)\.?\s+(?:um\s+)?(?:[01]?\d|2[0-3])(?:[:.]\d{2})?\s*(?:uhr|h)\b)/i.exec(
      input,
    )
  const text = german ? german[1].replace(/(\d)\.(\d)/, '$1:$2').replace(/\s*h$/i, ' Uhr') : input
  const match = [
    ...parseGerman(text, reference, options),
    ...parseEnglish(text, reference, options),
  ].sort((a, b) => b.text.length - a.text.length)[0]
  if (!match || match.end) return null
  const { start } = match
  const hasTime = start.isCertain('hour')
  if (!hasTime && !start.isCertain('day') && !start.isCertain('weekday')) return null
  const phrase = german?.[1] ?? match.text
  const index = german ? input.indexOf(phrase) : match.index
  const title = (
    line.slice(0, index).trimEnd() +
    ' ' +
    line.slice(index + phrase.length).trimStart()
  ).trim()
  if (!title) return null
  const pad = (n: number | null) => String(n ?? 0).padStart(2, '0')
  const date = [start.get('year'), pad(start.get('month')), pad(start.get('day'))].join('-')
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return null
  const dueAt = hasTime
    ? instant(date, pad(start.get('hour')) + ':' + pad(start.get('minute')), zone)
    : null
  return { title, dueDate: dueAt ? null : date, dueAt }
}
