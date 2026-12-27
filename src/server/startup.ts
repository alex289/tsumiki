import { startConnectorWorker } from './jobs/connectors'
import { startPushWorker } from './jobs/push'
import { startDeliveryWorker } from './jobs/webhooks'
import { readEnv } from './env'
import { backfillLinks } from './domain/wiki'
import { definePlugin } from 'nitro'
import { getDatabase } from './db/client'
import { startScheduler } from './jobs/reminders'

export default definePlugin((app) => {
  const db = getDatabase()
  const env = readEnv()
  backfillLinks(db)
  const stop = startScheduler(db)
  app.hooks.hook('close', startConnectorWorker(db, env))
  app.hooks.hook('close', startDeliveryWorker(db, env))
  app.hooks.hook('close', startPushWorker(db, env))
  app.hooks.hook('close', stop)
})
