import { createFileRoute, redirect } from '@tanstack/react-router'

// This page is now part of My work.
export const Route = createFileRoute('/my-issues')({
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true })
  },
})
