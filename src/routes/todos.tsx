import { createFileRoute, redirect } from '@tanstack/react-router'

// Notifications and bookmarks from earlier versions link to this address.
export const Route = createFileRoute('/todos')({
  beforeLoad: ({ search: { todo } }) => {
    throw redirect({ to: '/', search: { todo }, replace: true })
  },
})
