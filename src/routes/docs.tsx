import { createFileRoute } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { EmptyState, Page } from '../components/page'

export const Route = createFileRoute('/docs')({
  component: () => (
    <Page title="Docs" project>
      <EmptyState icon={FileText}>No documents yet</EmptyState>
    </Page>
  ),
})
