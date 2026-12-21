import { createFileRoute } from '@tanstack/react-router'
import { readCalendar } from '../../server/domain/calendar'
import { getDatabase } from '../../server/db/client'

export const Route = createFileRoute('/api/calendar.ics')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const result = readCalendar(getDatabase(), new URL(request.url).searchParams.get('token'))
        return new Response(result, {
          status: result ? 200 : 404,
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      },
    },
  },
})
