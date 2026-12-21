import type { Provider } from '../../lib/connectors'
import { github } from './github'
import { type Connector, SyncError } from './interface'

export function adapter(provider: Provider): Connector {
  if (provider === 'github') return github
  throw new SyncError('This provider is unavailable.')
}
