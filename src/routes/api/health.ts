import { createFileRoute } from '@tanstack/react-router'
import { getDatabase } from '../../server/db/client'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => {
        const headers = { 'Cache-Control': 'no-store' }
        try {
          getDatabase().$client.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()
          return Response.json({ status: 'ok' }, { headers })
        } catch {
          return Response.json({ status: 'unavailable' }, { status: 503, headers })
        }
      },
    },
  },
})
