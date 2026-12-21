import { createFileRoute } from '@tanstack/react-router'
import { SquareCheck } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/todos')({
  component: () => (
    <Page title="Todos">
      <EmptyState icon={SquareCheck}>No todos yet</EmptyState>
    </Page>
  ),
})
