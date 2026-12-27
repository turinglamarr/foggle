import { describe, expect, it } from 'vitest'
import type { FoggleEventV2 } from '@foggle/core'
import { redactRouteQuery, redactWebEvent } from '../src/redact.js'

function event(route: string, extra: Partial<FoggleEventV2> = {}): FoggleEventV2 {
  return {
    id: 'e1',
    ts: 1,
    v: 2,
    event: '$navigation',
    properties: { route },
    ...extra,
  }
}

describe('web redaction', () => {
  it('strips query strings from routes', () => {
    expect(redactRouteQuery(event('/pricing?token=secret')).properties?.route).toBe('/pricing')
  })

  it('strips hash fragments that carry access tokens', () => {
    const redacted = redactRouteQuery(event('/app#access_token=sekrit'))
    expect(redacted.properties?.route).toBe('/app')
    expect(redacted.redacted).toEqual(['route.query'])
  })

  it('strips at the earliest of ? or #', () => {
    expect(redactRouteQuery(event('/app#access_token=sekrit?still=hash')).properties?.route).toBe('/app')
    expect(redactRouteQuery(event('/app?x=1#access_token=sekrit')).properties?.route).toBe('/app')
  })

  it('drops listed envelope fields and property keys', () => {
    const redacted = redactWebEvent(
      event('/pricing', {
        user: 'user-1',
        userSig: `1700000000.${'ab'.repeat(32)}`,
        session: 'sess-1',
        properties: { route: '/pricing', widget: 'hero' },
      }),
      ['user', 'widget'],
    )
    expect(redacted.user).toBeUndefined()
    expect(redacted.userSig).toBeUndefined()
    expect(redacted.session).toBe('sess-1')
    expect(redacted.properties).toEqual({ route: '/pricing' })
    expect(redacted.redacted).toEqual(['user', 'widget'])
  })

  it('ignores inherited property keys', () => {
    const properties = Object.create({ widget: 'inherited' }) as Record<string, string>
    properties.route = '/pricing'
    const redacted = redactWebEvent(event('/pricing', { properties }), ['widget'])
    expect(redacted.properties).toEqual({ route: '/pricing' })
    expect(redacted.redacted).toBeUndefined()
  })
})
