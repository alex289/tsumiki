import { HeadContent, Scripts, createRootRoute, Outlet } from '@tanstack/react-router'
import { ProjectProvider } from '../components/projects'
import { projectSearch } from '../lib/project'
import { AccountAccess } from '../components/account-access'
import { loadAccount } from '../lib/account'
import { Navigation } from '../components/navigation'
import appCss from '../styles.css?url'
import icon from '../../docs/brand/tsumiki-app-icon.svg'

export const Route = createRootRoute({
  validateSearch: projectSearch,
  loader: () => loadAccount(),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Tsumiki' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: icon },
    ],
  }),
  component: App,
  shellComponent: RootDocument,
})

function App() {
  const view = Route.useLoaderData()
  const { project } = Route.useSearch()
  return (
    <AccountAccess view={view}>
      {view.account && (
        <ProjectProvider account={view.account} key={view.account.active.id + project}>
          <div className="min-h-dvh md:flex">
            <Navigation account={view.account} />
            <main key={view.account.active.id} className="min-w-0 flex-1 pb-20 md:pb-0">
              <Outlet />
            </main>
          </div>
        </ProjectProvider>
      )}
    </AccountAccess>
  )
}

const themeScript = `const theme = document.cookie.match(/(?:^|; *)tsumiki-theme=(light|dark)(?:;|$)/)?.[1];
if (theme === 'dark' || (!theme && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');`

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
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
