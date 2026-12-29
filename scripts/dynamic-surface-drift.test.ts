import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// foggle-cloud pins the same digests for its copies in src/mcp/dynamic-surface-validator.ts
// and test/fixtures/v2-shared-fixture.json. Change both repositories together.
const PINNED_DIGESTS = [
  ['packages/a2ui-cards/src/security/dynamicSurfaceValidator.ts', '8d0079aae52bea6205544d3579728374b42201f8d159c384adf56acf4aa6bdb5'],
  ['fixtures/v2-shared-fixture.json', 'c19483cd99914667b3413c1376a05976b416c63d00963c4708f74aecd4b064d9'],
] as const

describe('dynamic surface drift check', () => {
  it.each(PINNED_DIGESTS)('%s matches the pinned SHA-256', (path, digest) => {
    expect(createHash('sha256').update(readFileSync(join(process.cwd(), path))).digest('hex')).toBe(digest)
  })

  it('pins the number of shared vectors', () => {
    const fixture = JSON.parse(readFileSync(join(process.cwd(), 'fixtures/v2-shared-fixture.json'), 'utf8')) as {
      readonly dynamicA2uiSurface: { readonly vectors: readonly unknown[] }
    }
    expect(fixture.dynamicA2uiSurface.vectors).toHaveLength(55)
  })
})
