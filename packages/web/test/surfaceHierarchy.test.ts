import { describe, expect, it } from 'vitest'
import { sanitizeProperties, serializeSurfaceHierarchy, utf8Bytes } from '@foggle/core'
import { describeEventTaxonomy, enrichStudioEventProperties, surfaceHierarchyFromRoute } from '../src/eventTaxonomy.js'

describe('web surface hierarchy', () => {
  it('builds the required core spine without optional fields', () => {
    const taxonomy = describeEventTaxonomy({ event: '$navigation' })
    expect(taxonomy).toEqual({
      event_name: 'page_navigated',
      object: 'page',
      action: 'navigated',
      surface_hierarchy: 'root',
    })
  })

  it('accepts caller-supplied strings and readonly segment arrays', () => {
    const segments: readonly string[] = ['studio', 'lab', 'demo']
    const fromString = describeEventTaxonomy({ event: '$interaction', surfaceHierarchy: 'studio/lab/demo' })
    const fromArray = describeEventTaxonomy({ event: '$interaction', surfaceHierarchy: segments })
    expect(fromString.surface_hierarchy).toBe('studio/lab/demo')
    expect(fromArray).toEqual(fromString)
    const invalid = describeEventTaxonomy({ event: '$interaction', surfaceHierarchy: 'Invalid Surface' })
    expect(sanitizeProperties(invalid)).toBeUndefined()
  })

  it('normalizes automatically captured routes and preserves privacy placeholders', () => {
    expect(surfaceHierarchyFromRoute('/')).toBe('root')
    expect(surfaceHierarchyFromRoute('/Studio-Lab//Wallet_Home/')).toBe('studio_lab/wallet_home')
    expect(surfaceHierarchyFromRoute('/users/jane@example.com/orders')).toBe('users/:identifier/orders')
    expect(surfaceHierarchyFromRoute('/caf\u00e9')).toBe(':identifier')
    const deep = '/' + Array.from({ length: 10 }, (_, index) => 'section' + String.fromCharCode(97 + index)).join('/')
    expect(surfaceHierarchyFromRoute(deep).split('/')).toHaveLength(8)
  })

  it('keeps whole route segments within the 128-byte limit', () => {
    const route = '/' + ['a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24), 'd'.repeat(24), 'e'.repeat(24), 'f'].join('/')
    // Route normalization may replace long segments with privacy placeholders.
    const hierarchy = surfaceHierarchyFromRoute(route)
    expect(utf8Bytes(hierarchy)).toBeLessThanOrEqual(128)
    expect(serializeSurfaceHierarchy(hierarchy)).toBe(hierarchy)

    const longer = '/' + ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'].map(
      (segment) => segment + '_' + segment + '_' + segment,
    ).join('/')
    const limited = surfaceHierarchyFromRoute(longer)
    expect(utf8Bytes(limited)).toBeLessThanOrEqual(128)
    expect(serializeSurfaceHierarchy(limited)).toBe(limited)
    expect(longer.slice(1).split('/').slice(0, limited.split('/').length).join('/')).toBe(limited)
  })

  it('preserves explicit surfaces during Studio enrichment and rejects invalid ones on the wire', () => {
    const enriched = enrichStudioEventProperties(
      '$interaction',
      { surface_hierarchy: 'studio/lab', route: '/wallet' },
      {},
    )
    expect(enriched.surface_hierarchy).toBe('studio/lab')

    const existing = {
      event_name: 'wallet_opened',
      object: 'wallet',
      action: 'opened',
      surface_hierarchy: 'studio/lab',
      widget: 'wallet',
    }
    expect(enrichStudioEventProperties('$interaction', existing, {})).toEqual(existing)

    const invalid = enrichStudioEventProperties('$interaction', { ...existing, surface_hierarchy: '/bad/' }, {})
    expect(sanitizeProperties(invalid)).toBeUndefined()

    const automatic = enrichStudioEventProperties('$interaction', { route: '/wallet/settings' }, {})
    expect(automatic.surface_hierarchy).toBe('wallet/settings')
  })
})
