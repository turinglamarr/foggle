import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The downstream server repository pins the same digests for its copies of the validator
// and the shared fixture. Change both repositories together.
const PINNED_DIGESTS = [
  ['packages/a2ui-cards/src/security/dynamicSurfaceValidator.ts', 'db8e1df72c8fb87a5aa63e089bfe9b587cd1893fc872a8a85034e4e7a8078591'],
  ['fixtures/v2-shared-fixture.json', 'c411ffb164a1cc4c52f54074431d6f070965f8d25b1d2f8757b5d2773cd5d66c'],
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
