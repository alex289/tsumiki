import { expect, test } from 'vitest'
import { getRouter } from './router'

test('each request starts with an independent router', () => {
  const router = getRouter()
  expect(router).not.toBe(getRouter())
  expect(router.routesByPath['/']).toBeDefined()
})
