import type { Auth } from './auth'

const MiB = 1024 * 1024
export const bodyLimits = { auth: MiB / 4, anonymous: MiB, mcp: 16 * MiB, member: 128 * MiB }

// Start parses server function bodies before any handler runs, so the size has to be capped here.
// Only a signed-in user may send the large bodies that documents, sketches and vaults need.
async function bodyLimit(request: Request, auth: () => Auth) {
  const { pathname } = new URL(request.url)
  if (pathname.startsWith('/api/auth/')) return bodyLimits.auth
  if (pathname === '/mcp') return bodyLimits.mcp
  const session = await auth().api.getSession({
    headers: request.headers,
    query: { disableRefresh: true },
  })
  return session ? bodyLimits.member : bodyLimits.anonymous
}

export async function limitBody(request: Request, auth: () => Auth) {
  // The GitHub webhook streams and limits its own body.
  if (!request.body || new URL(request.url).pathname === '/api/github') return request
  const limit = await bodyLimit(request, auth)
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null
  let size = 0
  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > limit) controller.error(new Error('Request body too large.'))
        else controller.enqueue(chunk)
      },
    }),
  )
  const { method, headers, signal } = request
  const init: RequestInit & { duplex: 'half' } = { method, headers, signal, body, duplex: 'half' }
  return new Request(request.url, init)
}

// Consent and settings pages must never be framed by another site.
const headers = {
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
}
export function secure(response: Response) {
  const result = new Response(response.body, response)
  for (const [name, value] of Object.entries(headers))
    if (!result.headers.has(name)) result.headers.set(name, value)
  return result
}
