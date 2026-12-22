import { expect, test } from 'vitest'
import { cookies, testInstance } from './auth/test-support'
import { bodyLimits, limitBody, secure } from './http'

const url = 'http://localhost:3000'
function post(path: string, size: number, headers: HeadersInit = {}) {
  return new Request(url + path, { method: 'POST', body: new Uint8Array(size), headers })
}
function streamed(path: string, size: number) {
  const chunk = new Uint8Array(65536)
  let sent = 0
  const body = new ReadableStream({
    pull(controller) {
      if (sent >= size) return controller.close()
      sent += chunk.length
      controller.enqueue(chunk)
    },
  })
  const init: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' }
  return new Request(url + path, init)
}

test('bodies are capped by route and sign-in, with or without a declared length', async () => {
  const { auth, signup } = testInstance({ TSUMIKI_REGISTRATION: 'open' })
  const large = bodyLimits.anonymous + 1
  const length = { 'content-length': String(large) }
  expect(await limitBody(post('/_serverFn/x', large, length), () => auth)).toBeNull()
  const headers = cookies(await signup('user@example.org'))
  headers.set('content-length', String(large))
  const allowed = await limitBody(post('/_serverFn/x', large, headers), () => auth)
  expect((await allowed!.arrayBuffer()).byteLength).toBe(large)

  const unused = () => {
    throw Error('No session lookup expected')
  }
  const small = await limitBody(streamed('/api/auth/x', 65536), unused)
  expect((await small!.arrayBuffer()).byteLength).toBe(65536)
  const hidden = await limitBody(streamed('/api/auth/x', bodyLimits.auth + 1), unused)
  await expect(hidden!.arrayBuffer()).rejects.toThrow('too large')
  const page = new Request(url)
  expect(await limitBody(page, unused)).toBe(page)
})

test('responses forbid framing and keep headers a route has set', async () => {
  const headers = { 'Referrer-Policy': 'no-referrer', 'Set-Cookie': 'a=1' }
  const response = secure(new Response('ok', { status: 201, headers }))
  expect(response.status).toBe(201)
  expect(await response.text()).toBe('ok')
  expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'")
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(response.headers.getSetCookie()).toEqual(['a=1'])
  expect(secure(new Response(null, { status: 304 })).status).toBe(304)
})
