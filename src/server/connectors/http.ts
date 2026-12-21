import { SyncError } from './interface'

// Provider response bodies, redirect destinations and request headers may contain secrets.
// Only return actionable, fixed messages to the scheduler and the settings UI.
export async function upstream(url: URL, options: RequestInit) {
  let response: Response
  try {
    response = await fetch(url, { ...options, redirect: 'error' })
  } catch {
    throw new SyncError('Could not reach the source. Check the connection and try again.')
  }
  if (!response.ok) {
    await response.body?.cancel()
    switch (response.status) {
      case 401:
      case 403:
        throw new SyncError('Access denied. Check the token, permissions and API limits.')
      case 404:
        throw new SyncError('Source not found or inaccessible. Check the name and token.')
      case 429:
        throw new SyncError('Source rate limit reached. Try again later.')
      default:
        throw new SyncError('The source could not complete the request.')
    }
  }
  return response
}
