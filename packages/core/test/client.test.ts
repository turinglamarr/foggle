import { describe, expect, it } from 'vitest'
import { createFoggleClient } from '../src/client.js'
import { memorySink } from '../src/sinks.js'
import { isSafeEventName, sanitizeProperties, validateEventV2 } from '../src/validate.js'

describe('v2 validation', () => {
  it('accepts reserved web events and dotted custom names', () => {
    expect(isSafeEventName('$impression')).toBe(true)
    expect(isSafeEventName('$identify')).toBe(true)
    expect(isSafeEventName('pallet.scanned')).toBe(true)
    expect(isSafeEventName('$custom')).toBe(false)
    expect(isSafeEventName('$user')).toBe(false)
    expect(isSafeEventName('$alias')).toBe(false)
  })

  it('rejects nested properties and identity keys', () => {
    expect(sanitizeProperties({ warehouse: 'dock-1', weight_kg: 12 })).toEqual({
      warehouse: 'dock-1',
      weight_kg: 12,
    })
    expect(sanitizeProperties({ user: 'secret', warehouse: 'dock-1' })).toEqual({ warehouse: 'dock-1' })
    expect(sanitizeProperties({ nested: { a: 1 } as unknown as string })).toBeUndefined()
    expect(sanitizeProperties({ surface_hierarchy: ['studio', 'home'] })).toEqual({
      surface_hierarchy: 'studio/home',
    })
    expect(sanitizeProperties({ tags: ['a'] })).toBeUndefined()
  })

  it('validates a complete v2 envelope', () => {
    expect(
      validateEventV2({
        id: 'e_abc',
        ts: 1,
        v: 2,
        event: 'pallet.scanned',
        properties: { warehouse: 'a' },
      }),
    ).toEqual([])
  })
})

describe('createFoggleClient', () => {
  it('rejects $ events from a non-reserved adapter', () => {
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [memorySink()],
    })
    expect(() =>
      client.use({
        name: 'logistics',
        version: '0.0.1',
        events: [{ event: '$impression' }],
      }),
    ).toThrow(/reserved/)
    client.dispose()
  })

  it('tracks custom domain events after adapter registration', async () => {
    const sink = memorySink()
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [sink],
      consent: true,
    })
    client.use({
      name: 'logistics',
      version: '0.0.1',
      events: [{ event: 'pallet.scanned' }],
    })
    client.track('pallet.scanned', { warehouse: 'north', dock: '3', weight_kg: 18 })
    await client.flush()
    expect(sink.events).toHaveLength(1)
    expect(sink.events[0]?.event).toBe('pallet.scanned')
    expect(sink.events[0]?.properties).toEqual({ warehouse: 'north', dock: '3', weight_kg: 18 })
    client.dispose()
  })

  it('drops a tracked event when adapter redact throws', async () => {
    const sink = memorySink()
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [sink],
      consent: true,
    })
    client.use({
      name: 'logistics',
      version: '0.0.1',
      events: [{ event: 'pallet.scanned' }],
      redact() {
        throw new Error('redact failed')
      },
    })
    client.track('pallet.scanned', { warehouse: 'north' })
    await client.flush()
    expect(sink.events).toHaveLength(0)
    client.dispose()
  })

  it('still flushes and disposes when collector stop throws', async () => {
    const sink = memorySink()
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [sink],
      consent: true,
    })
    client.use({
      name: 'logistics',
      version: '0.0.1',
      events: [{ event: 'pallet.scanned' }],
      collectors: [
        {
          start() {
            throw new Error('start failed')
          },
          stop() {
            throw new Error('stop failed')
          },
        },
      ],
    })
    client.track('pallet.scanned', { warehouse: 'north' })
    expect(() => client.dispose()).not.toThrow()
    await client.flush()
    expect(sink.events).toHaveLength(1)
  })

  it('drops tracked events when consent is false', async () => {
    const sink = memorySink()
    const client = createFoggleClient({
      endpoint: 'https://in.foggle.test/v1/events',
      writeKey: 'wk',
      sinks: [sink],
      consent: false,
    })
    client.track('pallet.scanned', { warehouse: 'north' })
    await client.flush()
    expect(sink.events).toHaveLength(0)
    client.dispose()
  })
})
