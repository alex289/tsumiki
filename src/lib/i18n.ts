import { z } from 'zod'

export const localeSchema = z.enum(['de', 'en'])
export type Locale = z.infer<typeof localeSchema>

export function resolveLocale(cookie?: string, acceptLanguage = ''): Locale {
  const preference = localeSchema.safeParse(cookie)
  if (preference.success) return preference.data
  let best: Locale = 'en'
  let weight = 0
  for (const entry of acceptLanguage.split(',')) {
    const [tag, quality] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/)
    const locale = localeSchema.safeParse(tag.split('-')[0])
    const priority = quality === undefined ? 1 : Number(quality)
    if (locale.success && priority > weight && priority <= 1) {
      best = locale.data
      weight = priority
    }
  }
  return best
}

const en = {
  board: 'Board',
  todos: 'Todos',
  inbox: 'Inbox',
  docs: 'Docs',
  settings: 'Settings',
  language: 'Language',
}

const de: Record<keyof typeof en, string> = {
  board: 'Board',
  todos: 'Todos',
  inbox: 'Inbox',
  docs: 'Docs',
  settings: 'Einstellungen',
  language: 'Sprache',
}

export const messages = { en, de }
