import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const alias = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@foggle\/core$/, replacement: alias('./packages/core/src/index.ts') },
      { find: /^@foggle\/web$/, replacement: alias('./packages/web/src/index.ts') },
      { find: /^@foggle\/audit$/, replacement: alias('./packages/audit/src/index.ts') },
      { find: /^@foggle\/a2ui-cards$/, replacement: alias('./packages/a2ui-cards/src/index.ts') },
      { find: /^foggle$/, replacement: alias('./packages/react/src/index.ts') },
    ],
  },
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'dashboard/test/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
