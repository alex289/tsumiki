import { createFileRoute } from '@tanstack/react-router'
import { handleAuth } from '../server/auth'
export const Route = createFileRoute('/.well-known/$')({
  server: { handlers: { GET: ({ request }) => handleAuth(request) } },
})
