import { defineConfig } from '@playwright/test'

const baseURL = 'http://localhost:3177'
// Runs the tests that can only fail in a production build, which has to exist already.
const build = !!process.env.E2E_BUILD

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  grep: build ? /@build/ : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command:
      'node --import ./e2e/provider.mjs ' +
      (build
        ? '.output/server/index.mjs'
        : './node_modules/vite/bin/vite.js dev --host localhost --port 3177 --strictPort'),
    url: baseURL,
    env: {
      TSUMIKI_E2E: '1',
      PORT: '3177',
      HOST: 'localhost',
      TSUMIKI_URL: baseURL,
      TSUMIKI_REGISTRATION: 'open',
      // e2e/provider.mjs answers for these two.
      TSUMIKI_OIDC_0_ISSUER: 'https://company.fixture.example',
      TSUMIKI_OIDC_0_CLIENT_ID: 'tsumiki',
      TSUMIKI_OIDC_0_CLIENT_SECRET: 'fixture',
      TSUMIKI_OIDC_0_NAME: 'Company login',
      TSUMIKI_OIDC_1_NAME: 'Partner',
      TSUMIKI_OIDC_1_ISSUER: 'https://partner.fixture.example',
      TSUMIKI_OIDC_1_CLIENT_ID: 'tsumiki',
      TSUMIKI_OIDC_1_CLIENT_SECRET: 'fixture',
      TSUMIKI_WEBHOOK_HOSTS: '127.0.0.1',
      TSUMIKI_SECRET: 'test-only-'.repeat(4),
      TSUMIKI_DATA_DIR: './test-results/data-' + process.pid,
    },
    timeout: 60000,
  },
})
