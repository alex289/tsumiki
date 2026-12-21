import type { Provider } from '../../lib/connectors'
import { github } from './github'
import { azure } from './azure'
import type { Connector } from './interface'

export function adapter(provider: Provider): Connector {
  return { github, azure }[provider]
}
