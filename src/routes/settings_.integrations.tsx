import { SettingsNav } from '../components/settings-nav'
import { Connectors } from '../components/connectors'
import { Destinations } from '../components/destinations'
import { createFileRoute } from '@tanstack/react-router'
import { Page } from '../components/page'
import { AgentAccess } from '../components/agent-access'
export const Route = createFileRoute('/settings_/integrations')({ component: Integrations })
function Integrations() {
  return (
    <Page title="Settings" tabs={<SettingsNav />}>
      <div className="grid max-w-4xl gap-6 p-4 md:p-8 text-sm">
        <AgentAccess />
        <Destinations />
        <Connectors />
      </div>
    </Page>
  )
}
