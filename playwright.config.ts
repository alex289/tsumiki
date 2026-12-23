import { defineConfig } from '@playwright/test'

const baseURL = 'http://localhost:3177'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command:
      'node --import ./e2e/provider.mjs ./node_modules/vite/bin/vite.js dev --host localhost --port 3177 --strictPort',
    url: baseURL,
    env: {
      TSUMIKI_E2E: '1',
      TSUMIKI_URL: baseURL,
      TSUMIKI_REGISTRATION: 'open',
      TSUMIKI_OIDC_ISSUER: '',
      TSUMIKI_OIDC_CLIENT_ID: '',
      TSUMIKI_OIDC_CLIENT_SECRET: '',
      TSUMIKI_WEBHOOK_HOSTS: '127.0.0.1',
      TSUMIKI_SECRET: 'test-only-'.repeat(4),
      TSUMIKI_DATA_DIR: './test-results/data-' + process.pid,
    },
    timeout: 60000,
  },
})
