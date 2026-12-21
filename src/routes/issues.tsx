import { createFileRoute } from '@tanstack/react-router'
import { List } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/issues')({
  component: () => (
    <Page title="Issues" project issueViews>
      <EmptyState icon={List}>No issues yet</EmptyState>
    </Page>
  ),
})
