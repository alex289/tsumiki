import { definePlugin } from 'nitro'
import { getDatabase } from './db/client'
import { startScheduler } from './jobs/reminders'

export default definePlugin((app) => {
  const stop = startScheduler(getDatabase())
  app.hooks.hook('close', stop)
})
