import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { statsView } from '../server/domain/stats'
import { statsQuery } from './stats'

export const getStats = createServerFn({ method: 'GET' })
  .validator(statsQuery)
  .handler(({ data }) => statsView(context(), data))
