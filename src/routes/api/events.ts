import { createFileRoute } from '@tanstack/react-router'
import { id } from '../../lib/project'
import { context } from '../../server/context'
import { workspaceStream } from '../../server/domain/events'

export const Route = createFileRoute('/api/events')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const workspaceId = id.safeParse(new URL(request.url).searchParams.get('workspaceId'))
        if (!workspaceId.success) return new Response(null, { status: 400 })
        return workspaceStream(context(), workspaceId.data, request.signal)
      },
    },
  },
})
