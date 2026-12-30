import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { memorySink } from '../src/sinks.js'
import {
  classifyDependencyErrorCode,
  createServerFoggleClient,
  validateServerIngestEndpoint,
} from '../src/server.js'

describe('@foggle/core/server', () => {
  it('enforces SSRF-safe ingest endpoints (https required; http only on loopback)', () => {
    expect(validateServerIngestEndpoint('https://ingest.foggle.turinglamarr.xyz/v2/events')).toBe(
      'https://ingest.foggle.turinglamarr.xyz/v2/events',
    )
    expect(validateServerIngestEndpoint('http://127.0.0.1:8787/v2/events')).toBe(
      'http://127.0.0.1:8787/v2/events',
    )
    expect(validateServerIngestEndpoint('http://[::1]:8787/v2/events')).toBe(
      'http://[::1]:8787/v2/events',
    )
    expect(validateServerIngestEndpoint('http://localhost:8787/v2/events')).toBe(
      'http://localhost:8787/v2/events',
    )
    expect(() => validateServerIngestEndpoint('http://169.254.169.254/latest/meta-data')).toThrow()
    expect(() => validateServerIngestEndpoint('https://user:pass@ingest.example.com/v2/events')).toThrow()
    expect(() => validateServerIngestEndpoint('https://ingest.example.com/v2/events?key=secret')).toThrow()
    expect(() => validateServerIngestEndpoint('https://ingest.example.com/v2/events#frag')).toThrow()
  })

  it('measures successful and failing server dependency calls with zero body/header reads and owner override', async () => {
    const sink = memorySink()
    const clock = { now: 1000 }
    const client = createServerFoggleClient({
      endpoint: 'https://ingest.example.com/v2/events',
      writeKey: 'wk_server_secret',
      owner: 'commerce/platform',
      sinks: [sink],
      fetch: async () => new Response(null, { status: 202 }),
      now: () => clock.now,
    })

    const response = new Response('{"card":"4111111111111111"}', {
      status: 201,
      headers: { authorization: 'Bearer super-secret', 'set-cookie': 'sid=secret' },
    })
    const returned = await client.measureDependencyCall(
      {
        dependencyName: 'stripe',
        operationName: 'payment_intents.create',
        flowName: 'checkout',
        owner: 'commerce/checkout-pod',
        route: '/api/checkout/12345?token=hidden',
      },
      async () => { clock.now += 42; return response },
    )
    expect(returned).toBe(response)
    expect(response.bodyUsed).toBe(false)

    const supabaseResult = await client.measureDependencyCall(
      {
        dependencyName: 'supabase',
        operationName: 'orders.insert',
        flowName: 'checkout',
        checkReturnedError: true,
      },
      async () => { clock.now += 85; return { data: null, error: { message: 'raw pii jane@example.com' } } },
    )
    expect(supabaseResult.error).toBeDefined()

    const thrown = Object.assign(new Error('socket timeout'), { name: 'TimeoutError' })
    await expect(
      client.measureDependencyCall(
        { dependencyName: 'plaid', operationName: 'link.token.create' },
        async () => {
          clock.now += 15
          throw thrown
        },
      ),
    ).rejects.toBe(thrown)

    await client.flush()
    const calls = sink.events.filter((event) => event.event === '$dependency_call')
    expect(calls).toHaveLength(3)
    expect(calls[0]?.properties).toEqual({
      dependency_name: 'stripe',
      dependency_operation: 'payment_intents.create',
      dependency_boundary: 'server',
      dependency_status_code: 201,
      dependency_duration_milliseconds: 42,
      flow_name: 'checkout',
      route: '/api/checkout/:identifier',
      owner: 'commerce/checkout-pod',
    })
    expect(calls[1]?.properties).toMatchObject({
      dependency_name: 'supabase',
      dependency_operation: 'orders.insert',
      dependency_boundary: 'server',
      dependency_error_code: 'unknown_error',
      dependency_duration_milliseconds: 85,
      owner: 'commerce/platform',
    })
    expect(calls[2]?.properties).toMatchObject({
      dependency_name: 'plaid',
      dependency_boundary: 'server',
      dependency_error_code: 'timeout',
      dependency_duration_milliseconds: 15,
      owner: 'commerce/platform',
    })
    expect(JSON.stringify(calls)).not.toMatch(/4111111111111111|super-secret|sid=secret|jane@example.com|wk_server_secret|hidden/)
  })

  it('discards an in-flight measurement when revokeConsent() is called', async () => {
    const sink = memorySink()
    const client = createServerFoggleClient({
      endpoint: 'https://ingest.example.com/v2/events',
      writeKey: 'wk_server_secret',
      sinks: [sink],
      fetch: async () => new Response(null, { status: 202 }),
    })

    const result = await client.measureDependencyCall(
      { dependencyName: 'stripe', operationName: 'charges.create' },
      async () => {
        client.revokeConsent()
        return 'ok'
      },
    )
    expect(result).toBe('ok')
    await client.flush()
    expect(sink.events).toEqual([])
  })

  it('classifies HTTP status codes and thrown errors into the closed DependencyErrorCode set', () => {
    expect(classifyDependencyErrorCode(200)).toBeUndefined()
    expect(classifyDependencyErrorCode(400)).toBe('invalid_request')
    expect(classifyDependencyErrorCode(401)).toBe('unauthorized')
    expect(classifyDependencyErrorCode(403)).toBe('forbidden')
    expect(classifyDependencyErrorCode(404)).toBe('not_found')
    expect(classifyDependencyErrorCode(429)).toBe('rate_limited')
    expect(classifyDependencyErrorCode(418)).toBe('other_client_error')
    expect(classifyDependencyErrorCode(503)).toBe('server_error')
    expect(classifyDependencyErrorCode(undefined, Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('aborted')
  })

  it('strips URL credentials, query, and hash from dependency operation names and caps long paths', async () => {
    const sink = memorySink()
    const client = createServerFoggleClient({
      endpoint: 'https://ingest.example.com/v2/events',
      writeKey: 'wk_server_secret',
      sinks: [sink],
      fetch: async () => new Response(null, { status: 202 }),
    })
    await client.measureDependencyCall(
      {
        dependencyName: 'customers',
        operationName: 'https://user:pass@api.example.com/v1/customers/cus_123?secret=tok#frag',
      },
      async () => 'ok',
    )
    const longPath = `/v1/${'segment'.repeat(20)}`
    await client.measureDependencyCall(
      { dependencyName: 'customers', operationName: longPath },
      async () => 'ok',
    )
    await client.flush()
    const operations = sink.events.map((event) => String(event.properties?.dependency_operation ?? ''))
    expect(operations[0]).not.toMatch(/user|pass|secret|tok|frag|api\.example/)
    expect(operations[0]).toContain('/v1/customers/')
    expect(new TextEncoder().encode(operations[1] ?? '').length).toBeLessThanOrEqual(64)
  })

  it('accepts an http://[::1] ingest endpoint through the server client', async () => {
    const sink = memorySink()
    const client = createServerFoggleClient({
      endpoint: 'http://[::1]:8787/v2/events',
      writeKey: 'wk_server_secret',
      sinks: [sink],
      fetch: async () => new Response(null, { status: 202 }),
    })
    await client.measureDependencyCall({ dependencyName: 'stripe', operationName: 'charges.create' }, async () => 'ok')
    await client.flush()
    expect(sink.events).toHaveLength(1)
    client.dispose()
  })

  it('keeps @foggle/core/server excluded from browser bundles via package.json exports and index.ts', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'packages/core/package.json'), 'utf8'))
    expect(pkg.exports['./server'].browser).toBeNull()
    const indexSrc = readFileSync(join(process.cwd(), 'packages/core/src/index.ts'), 'utf8')
    expect(indexSrc).not.toContain('./server.js')
  })
})
