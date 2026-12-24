import { createFileRoute } from '@tanstack/react-router'
import { getAuth } from '../../server/auth'
import { getDatabase } from '../../server/db/client'
import { readFile } from '../../server/domain/files'

export const Route = createFileRoute('/api/files/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const ctx = { auth: getAuth(), db: getDatabase(), headers: request.headers }
        const file = await readFile(ctx, params.id)
        if (!file)
          return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
        return new Response(new Uint8Array(file.data), {
          headers: {
            'Content-Type': file.type,
            'Content-Disposition':
              'inline' + (file.name ? "; filename*=UTF-8''" + encodeURIComponent(file.name) : ''),
            // A file never changes under the same ID.
            'Cache-Control': 'private, max-age=31536000, immutable',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
          },
        })
      },
    },
  },
})
