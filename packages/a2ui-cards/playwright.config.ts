import { defineConfig } from '@playwright/test'

const e2ePort = Number(process.env.FOGGLE_E2E_PORT ?? '4177')

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.e2e\.ts/,
  timeout: 30_000,
  use: {
    headless: true,
    baseURL: `http://127.0.0.1:${e2ePort}`,
    deviceScaleFactor: 2,
  },
  webServer: {
    command: 'node e2e/serve.mjs',
    port: e2ePort,
    reuseExistingServer: false,
  },
})
