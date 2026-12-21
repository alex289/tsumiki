import { definePlugin } from 'nitro'
import { getDatabase } from './db/client'

export default definePlugin(() => {
  getDatabase()
})
