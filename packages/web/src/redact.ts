import type { FoggleEventV2, FogglePrimitive } from '@foggle/core'

const ENVELOPE_FIELDS = new Set(['user', 'userSig', 'anon', 'session'])

function isQueryField(field: string): boolean {
  return field === 'url.query' || field === 'route.query'
}

function stripRouteQuery(route: string): string {
  return route.split(/[?#]/, 1)[0] ?? route
}

function routeHasSecretSuffix(route: string): boolean {
  return route.includes('?') || route.includes('#')
}

export function redactRouteQuery(event: FoggleEventV2): FoggleEventV2 {
  const route = event.properties?.route
  if (typeof route !== 'string') return event
  if (!routeHasSecretSuffix(route)) return event
  const properties: Record<string, FogglePrimitive> = {
    ...(event.properties ?? {}),
    route: stripRouteQuery(route),
  }
  return {
    ...event,
    properties,
    redacted: [...(event.redacted ?? []), 'route.query'],
  }
}

function redactEnvelopeField(event: FoggleEventV2, field: string): FoggleEventV2 {
  if (field === 'user') return dropEnvelopeUser(event)
  if (field === 'userSig') return dropEnvelopeUserSig(event)
  if (field === 'anon') return dropEnvelopeAnon(event)
  if (field === 'session') return dropEnvelopeSession(event)
  return event
}

function dropEnvelopeUser(event: FoggleEventV2): FoggleEventV2 {
  if (!Object.hasOwn(event, 'user') && !Object.hasOwn(event, 'userSig')) return event
  const { user: _dropped, userSig: _droppedSig, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), 'user'] }
}

function dropEnvelopeUserSig(event: FoggleEventV2): FoggleEventV2 {
  if (!Object.hasOwn(event, 'userSig')) return event
  const { userSig: _dropped, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), 'userSig'] }
}

function dropEnvelopeAnon(event: FoggleEventV2): FoggleEventV2 {
  if (!Object.hasOwn(event, 'anon')) return event
  const { anon: _dropped, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), 'anon'] }
}

function dropEnvelopeSession(event: FoggleEventV2): FoggleEventV2 {
  if (!Object.hasOwn(event, 'session')) return event
  const { session: _dropped, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), 'session'] }
}

function redactPropertyField(event: FoggleEventV2, field: string): FoggleEventV2 {
  if (event.properties === undefined) return event
  if (!Object.hasOwn(event.properties, field)) return event
  const { [field]: _dropped, ...rest } = event.properties
  return {
    ...event,
    properties: rest,
    redacted: [...(event.redacted ?? []), field],
  }
}

export function redactWebEvent(event: FoggleEventV2, fields: readonly string[] = []): FoggleEventV2 {
  return fields.reduce((current, field) => {
    if (isQueryField(field)) return redactRouteQuery(current)
    if (ENVELOPE_FIELDS.has(field)) return redactEnvelopeField(current, field)
    return redactPropertyField(current, field)
  }, event)
}
