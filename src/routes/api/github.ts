import { createFileRoute } from '@tanstack/react-router'
import { githubHook } from '../../server/connectors/hook'
import { getDatabase } from '../../server/db/client'
import { readEnv } from '../../server/env'

export const Route = createFileRoute('/api/github')({
  server: {
    handlers: {
      POST: ({ request }) => githubHook(request, getDatabase(), readEnv()),
    },
  },
})
