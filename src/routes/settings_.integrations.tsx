import { Connectors } from '../components/connectors'
import { Destinations } from '../components/destinations'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Page } from '../components/page'
import { AgentAccess } from '../components/agent-access'
export const Route = createFileRoute('/settings_/integrations')({ component: Integrations })
function Integrations() {
  return (
    <Page
      title="Integrations"
      tabs={
        <Link className="text-sm text-subtle hover:underline" to="/settings">
          Back to settings
        </Link>
      }
    >
      <div className="grid max-w-4xl gap-6 p-4 md:p-8 text-sm">
        <AgentAccess />
        <Destinations />
        <Connectors />
      </div>
    </Page>
  )
}
