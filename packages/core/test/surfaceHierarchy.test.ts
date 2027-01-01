import { describe, expect, it } from 'vitest'
import { createFoggleClient } from '../src/client.js'
import { memorySink } from '../src/sinks.js'
import type { CoreEventTaxonomy, EventTaxonomy, FogglePrimitive, FoggleEventV2 } from '../src/types.js'
import { isFogglePrimitive, sanitizeProperties, serializeSurfaceHierarchy, utf8Bytes, validateEventV2 } from '../src/validate.js'

describe('surface hierarchy serialization', () => {
  it('serializes strings and readonly segment arrays to the same canonical string', () => {
    const segments: readonly string[] = Object.freeze(['studio', 'lab', 'demo'])
    expect(serializeSurfaceHierarchy('studio/lab/demo')).toBe('studio/lab/demo')
    expect(serializeSurfaceHierarchy(segments)).toBe('studio/lab/demo')
    expect(sanitizeProperties({ surface_hierarchy: segments })).toEqual({ surface_hierarchy: 'studio/lab/demo' })
    expect(segments).toEqual(['studio', 'lab', 'demo'])
    expect(serializeSurfaceHierarchy('studio')).toBe('studio')
    expect(serializeSurfaceHierarchy(['studio'])).toBe('studio')
    expect(serializeSurfaceHierarchy('users/:identifier/order_history/2026')).toBe('users/:identifier/order_history/2026')
  })

  it('accepts eight segments and exactly 128 UTF-8 bytes', () => {
    const segments = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
    expect(serializeSurfaceHierarchy(segments)).toBe(segments.join('/'))
    expect(serializeSurfaceHierarchy(segments.join('/'))).toBe(segments.join('/'))
    const maximum = ['a'.repeat(63), 'b'.repeat(64)]
    expect(utf8Bytes(maximum.join('/'))).toBe(128)
    expect(serializeSurfaceHierarchy(maximum)).toBe(maximum.join('/'))
    expect(serializeSurfaceHierarchy(maximum.join('/'))).toBe(maximum.join('/'))
  })

  const invalidInputs: readonly (readonly [string, unknown])[] = [
    ['empty string', ''],
    ['root slash', '/'],
    ['empty array', []],
    ['leading slash', '/studio/lab'],
    ['trailing slash', 'studio/lab/'],
    ['repeated slash', 'studio//lab'],
    ['empty array segment', ['studio', '', 'lab']],
    ['slash inside an array segment', ['studio/lab', 'demo']],
    ['sparse array', ['studio', , 'lab']],
    ['nine segments', 'one/two/three/four/five/six/seven/eight/nine'],
    ['nine array segments', ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']],
    ['129 bytes', 'a'.repeat(129)],
    ['129 bytes across segments', ['a'.repeat(64), 'b'.repeat(64)]],
    ['uppercase', 'Studio/lab'],
    ['uppercase array segment', ['Studio', 'lab']],
    ['surrounding whitespace', ' studio/lab '],
    ['embedded whitespace', 'studio lab'],
    ['control character', 'studio\n'],
    ['leading underscore', '_studio'],
    ['trailing underscore', 'studio_'],
    ['repeated underscore', 'studio__lab'],
    ['bare placeholder', ':'],
    ['hyphen', 'studio-lab'],
    ['multi-byte characters', 'caf\u00e9/menu'],
    ['multi-byte characters beyond 128 bytes', '\u00e9'.repeat(65)],
    ['emoji beyond 128 bytes', ['\ud83d\ude00'.repeat(33)]],
    ['null', null],
    ['undefined', undefined],
    ['number', 42],
    ['boolean', false],
    ['object', { surface: 'studio' }],
    ['non-string array segment', ['studio', 42]],
    ['nested array segment', ['studio', ['lab']]],
    ['null array segment', ['studio', null]],
    ['object that converts to a valid segment', [{ toString: () => 'studio' }]],
  ]

  it.each(invalidInputs)('rejects %s', (_description, input) => {
    expect(serializeSurfaceHierarchy(input)).toBeUndefined()
    expect(sanitizeProperties({ surface_hierarchy: input })).toBeUndefined()
  })

  it('emits only flat primitive properties from the client', async () => {
    const sink = memorySink()
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [sink],
      consent: true,
    })
    const taxonomy: CoreEventTaxonomy = {
      event_name: 'wallet_opened',
      object: 'wallet',
      action: 'opened',
      surface_hierarchy: 'studio/lab',
    }
    const extended: EventTaxonomy = {
      ...taxonomy,
      object_detail: 'wallet.open',
      ui_object_detail: 'Open wallet',
      ui_access_point: 'main',
    }

    client.track('wallet.opened', { ...taxonomy, surface_hierarchy: ['studio', 'lab'] as const })
    client.track('wallet.opened', taxonomy)
    client.track('wallet.opened', extended)
    client.track('wallet.opened', { surface_hierarchy: '/invalid' })
    // @ts-expect-error Other properties cannot contain arrays.
    client.track('wallet.opened', { surface_hierarchy: 'studio', tags: ['one'] })
    await client.flush()

    expect(sink.events).toHaveLength(3)
    expect(sink.events.map((event) => event.properties)).toEqual([taxonomy, taxonomy, extended])
    sink.events.forEach((event) => {
      expect(validateEventV2(event)).toEqual([])
      expect(Object.values(event.properties ?? {}).every(isFogglePrimitive)).toBe(true)
      expect(JSON.parse(JSON.stringify(event)).properties.surface_hierarchy).toBe('studio/lab')
    })
    expect(isFogglePrimitive(['studio', 'lab'])).toBe(false)
    expect(sanitizeProperties({ tags: ['studio'] })).toBeUndefined()

    const invalidWireEvent: FoggleEventV2 = {
      ...sink.events[0]!,
      properties: { surface_hierarchy: 'Studio/Lab' },
    }
    expect(validateEventV2(invalidWireEvent)).toContain('properties are invalid')
    const primitive: FogglePrimitive = sink.events[0]!.properties!.surface_hierarchy!
    expect(typeof primitive).toBe('string')
    client.dispose()
  })
})
