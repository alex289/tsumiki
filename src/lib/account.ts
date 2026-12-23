import { sidebarPreference } from './sidebar'
import { getCookie, setCookie } from '@tanstack/react-start/server'
import { createServerFn } from '@tanstack/react-start'
import { context, refreshSession } from '../server/context'
import { accountView, workspaceAction, WorkspaceError } from '../server/domain/workspaces'
import { actionSchema, themes } from './workspace'

export const loadAccount = createServerFn({ method: 'GET' }).handler(async () => {
  const ctx = context()
  await refreshSession(ctx)
  const view = await accountView(ctx)
  const cookie = getCookie('tsumiki-theme')
  const theme = view.account?.theme ?? themes.find((t) => t === cookie) ?? 'system'
  if (view.account && theme !== cookie) saveThemeCookie(theme)
  return { ...view, theme, sidebar: sidebarPreference.parse(getCookie('tsumiki-sidebar')) }
})
function saveThemeCookie(theme: (typeof themes)[number]) {
  setCookie('tsumiki-theme', theme, { path: '/', maxAge: 31536000, sameSite: 'lax' })
}

export const updateAccount = createServerFn({ method: 'POST' })
  .validator(actionSchema)
  .handler(async ({ data }): Promise<{ link?: string; error?: string }> => {
    try {
      const result = await workspaceAction(context(), data)
      if (data.action === 'theme') saveThemeCookie(data.theme)
      return result
    } catch (error) {
      return {
        error:
          error instanceof WorkspaceError
            ? error.message
            : 'Unable to complete that action. Check your permissions and try again.',
      }
    }
  })
