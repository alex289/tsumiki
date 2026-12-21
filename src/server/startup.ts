import { startConnectorWorker } from './jobs/connectors'
import { startDeliveryWorker } from './jobs/webhooks'
import { readEnv } from './env'
import { backfillLinks } from './domain/wiki'
import { definePlugin } from 'nitro'
import { getDatabase } from './db/client'
import { startScheduler } from './jobs/reminders'

export default definePlugin((app) => {
  const db = getDatabase()
  backfillLinks(db)
  const stop = startScheduler(db)
  app.hooks.hook('close', startConnectorWorker(db, readEnv()))
  app.hooks.hook('close', startDeliveryWorker(db, readEnv()))
  app.hooks.hook('close', stop)
})
