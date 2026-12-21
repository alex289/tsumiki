import { createServerFn } from '@tanstack/react-start'
import { getCookie, getRequestHeader } from '@tanstack/react-start/server'
import { resolveLocale } from './i18n'

export const getPreferences = createServerFn({ method: 'GET' }).handler(() => ({
  locale: resolveLocale(getCookie('tsumiki-locale'), getRequestHeader('accept-language')),
}))
