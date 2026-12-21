import { createFileRoute } from '@tanstack/react-router'
import { Inbox } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/inbox')({
  component: () => (
    <Page title="Inbox">
      <EmptyState icon={Inbox}>Your inbox is empty</EmptyState>
    </Page>
  ),
})
