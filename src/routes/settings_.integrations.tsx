import { createFileRoute } from '@tanstack/react-router'
import { IntegrationsHub } from '../components/integrations'
import { Page } from '../components/page'
import { SettingsNav } from '../components/settings-nav'

export const Route = createFileRoute('/settings_/integrations')({ component: Integrations })

function Integrations() {
  return (
    <Page title="Settings" tabs={<SettingsNav />}>
      <IntegrationsHub />
    </Page>
  )
}
