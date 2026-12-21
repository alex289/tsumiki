import { createFileRoute } from '@tanstack/react-router'
import { Settings } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/settings')({
  component: () => (
    <Page title="Settings">
      <EmptyState icon={Settings}>No settings available yet</EmptyState>
    </Page>
  ),
})
