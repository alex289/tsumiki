import { getDatabase } from './client.ts'

getDatabase().$client.close()
