import { createFileRoute } from '@tanstack/react-router'
import { CircleDot } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/my-issues')({
  component: () => (
    <Page title="My issues">
      <EmptyState icon={CircleDot}>No issues assigned to you</EmptyState>
    </Page>
  ),
})
