import { readEnv } from '../env'
export function handleMcp(request: Request) {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(readEnv().TSUMIKI_URL).origin)
    return new Response(null, { status: 403 })
  return new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } })
}
