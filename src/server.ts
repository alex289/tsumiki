import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { getAuth } from './server/auth'
import { limitBody, secure } from './server/http'

export default createServerEntry({
  async fetch(request, options) {
    const limited = await limitBody(request, getAuth)
    // The rest of the body is never read, so the connection cannot be reused.
    if (!limited)
      return secure(new Response(null, { status: 413, headers: { Connection: 'close' } }))
    const response = secure(await handler.fetch(limited, options))
    if (new URL(request.url).pathname === '/sw.js')
      response.headers.set('Cache-Control', 'no-cache')
    return response
  },
})
