import { HeadContent, Scripts, createRootRoute, Outlet } from '@tanstack/react-router'
import { AccountAccess } from '../components/account-access'
import { loadAccount } from '../lib/account'
import { Navigation } from '../components/navigation'
import appCss from '../styles.css?url'
import icon from '../../docs/brand/tsumiki-app-icon.svg'

export const Route = createRootRoute({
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
  return (
    <AccountAccess view={view}>
      {view.account && (
        <div className="min-h-dvh md:flex">
          <Navigation account={view.account} />
          <main key={view.account.active.id} className="min-w-0 flex-1 pb-20 md:pb-0">
            <Outlet />
          </main>
        </div>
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
