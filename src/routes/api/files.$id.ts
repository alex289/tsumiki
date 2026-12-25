import { createFileRoute } from '@tanstack/react-router'
import { getAuth } from '../../server/auth'
import { getDatabase } from '../../server/db/client'
import { readFile } from '../../server/domain/files'

export const Route = createFileRoute('/api/files/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const ctx = { auth: getAuth(), db: getDatabase(), headers: request.headers }
        // A file never changes under the same ID, so the ID also identifies the content.
        const tag = '"' + params.id + '"'
        const known = request.headers.get('If-None-Match')?.includes(tag) ?? false
        const file = await readFile(ctx, params.id, !known)
        if (!file)
          return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
        return new Response(file.data && new Uint8Array(file.data), {
          status: known ? 304 : 200,
          headers: {
            'Content-Type': file.type,
            // The browser keeps the name it got with the content.
            ...(file.name && {
              'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(file.name),
            }),
            ETag: tag,
            // The browser may keep the file, but has to ask whether the user can still see it.
            'Cache-Control': 'private, no-cache',
            'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
            'Cross-Origin-Resource-Policy': 'same-origin',
          },
        })
      },
    },
  },
})
