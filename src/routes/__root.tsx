import { ErrorPage } from '../components/error-page'
import { useEffect } from 'react'
import {
  HeadContent,
  Scripts,
  createRootRoute,
  Outlet,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { ItemActions } from '../components/item-actions'
import { SelectionBar } from '../components/selection-bar'
import { ProjectProvider } from '../components/projects'
import { SidePanel } from '../components/side-panel'
import { Toaster } from '../components/ui/toast'
import { projectSearch } from '../lib/project'
import { AccountAccess } from '../components/account-access'
import { loadAccount, updateAccount } from '../lib/account'
import { registerServiceWorker } from '../lib/browser-notifications'
import { useSidebar } from '../components/sidebar'
import { Navigation } from '../components/navigation'
import { TooltipProvider } from '../components/ui/tooltip'
import appCss from '../styles.css?url'
import icon from '../../docs/brand/tsumiki-app-icon.svg'

export const Route = createRootRoute({
  validateSearch: projectSearch,
  loader: () => loadAccount(),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Tsumiki' },
      { name: 'theme-color', content: '#5b5bd6' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      { name: 'apple-mobile-web-app-title', content: 'Tsumiki' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/tsumiki-180.png' },
      { rel: 'icon', type: 'image/svg+xml', href: icon },
    ],
  }),
  component: App,
  notFoundComponent: () => <ErrorPage missing />,
  errorComponent: () => <ErrorPage />,
  shellComponent: RootDocument,
})

function App() {
  const view = Route.useLoaderData()
  // Keep the layout when the project provider remounts for a different workspace.
  const sidebar = useSidebar(view.sidebar)
  const { project, workspace } = Route.useSearch()
  const navigate = useNavigate()
  const router = useRouter()
  const account = view.account
  useEffect(() => {
    void registerServiceWorker()
  }, [])
  useEffect(() => {
    if (!workspace || !account) return
    let cancelled = false
    async function switchWorkspace() {
      if (!account || !workspace) return
      try {
        if (account.active.id !== workspace && account.workspaces.some((w) => w.id === workspace)) {
          const result = await updateAccount({ data: { action: 'switch', workspaceId: workspace } })
          if (cancelled || result.error) return
          await router.invalidate()
        }
      } catch {
        // Leave the active workspace unchanged if switching fails.
      } finally {
        if (!cancelled)
          await navigate({
            to: '.',
            search: (old) => ({ ...old, workspace: undefined }),
            replace: true,
          }).catch(() => {})
      }
    }
    void switchWorkspace()
    return () => {
      cancelled = true
    }
  }, [account, navigate, router, workspace])
  return (
    <TooltipProvider>
      <AccountAccess view={view}>
        {view.account && (
          <ProjectProvider account={view.account} key={view.account.active.id}>
            <ItemActions>
              <div className="min-h-dvh md:flex">
                <Navigation account={view.account} sidebar={sidebar} />
                <main
                  key={project}
                  className="min-w-0 flex-1 pb-[calc(68px+env(safe-area-inset-bottom))] md:pb-0"
                >
                  <Outlet />
                </main>
                <SidePanel />
              </div>
              <SelectionBar />
            </ItemActions>
            <Toaster />
          </ProjectProvider>
        )}
      </AccountAccess>
    </TooltipProvider>
  )
}

const themeScript = `if (document.documentElement.dataset.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark');`

function RootDocument({ children }: { children: React.ReactNode }) {
  const theme = Route.useLoaderData()?.theme ?? 'system'
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const sync = () =>
      document.documentElement.classList.toggle(
        'dark',
        theme === 'dark' || (theme === 'system' && system.matches),
      )
    sync()
    system.addEventListener('change', sync)
    return () => system.removeEventListener('change', sync)
  }, [theme])
  return (
    <html
      lang="en"
      data-theme={theme}
      className={theme === 'dark' ? 'dark' : undefined}
      suppressHydrationWarning
    >
      <head>
        <script>{themeScript}</script>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
