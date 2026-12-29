import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// foggle-cloud pins the same digests for its copies in src/mcp/dynamic-surface-validator.ts
// and test/fixtures/v2-shared-fixture.json. Change both repositories together.
const PINNED_DIGESTS = [
  ['packages/a2ui-cards/src/security/dynamicSurfaceValidator.ts', '556c130eda3c75fc5bab4f3f519054880cced6861ef689b161b6043d35af5157'],
  ['fixtures/v2-shared-fixture.json', 'dc8a2099aeecf77c40fc13d9983b113be5a9e57173fd1afeefd3e05e84bad69f'],
] as const

describe('dynamic surface drift check', () => {
  it.each(PINNED_DIGESTS)('%s matches the pinned SHA-256', (path, digest) => {
    expect(createHash('sha256').update(readFileSync(join(process.cwd(), path))).digest('hex')).toBe(digest)
  })
})
