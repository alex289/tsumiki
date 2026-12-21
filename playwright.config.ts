import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3177'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'pnpm exec vite dev --host 127.0.0.1 --port 3177 --strictPort',
    url: baseURL,
    env: { TSUMIKI_SECRET: 'test-only-'.repeat(4), TSUMIKI_DATA_DIR: './test-results/data' },
    timeout: 60000,
  },
})
