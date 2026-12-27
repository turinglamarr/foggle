/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { memorySink, memoryStorage } from '@foggle/core'
import type { FoggleConfig } from '@foggle/web'
import { FoggleProvider } from '../src/provider.js'

const config: FoggleConfig = {
  version: 1,
  widgets: [{ id: 'hero', slot: 'home', order: 0 }],
  ranking: { explorationRate: 0 },
}

async function navigationEvent(redact: string[]): Promise<Record<string, unknown> | undefined> {
  const sink = memorySink()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  root.render(
    createElement(FoggleProvider, {
      config: { ...config, privacy: { redact } },
      userId: 'user-1',
      sendUserIdAsIdentity: true,
      storage: memoryStorage(),
      sinks: [sink],
      consent: true,
      initialLocation: '/pricing?token=secret',
      autoTrack: false,
      vitals: false,
      flushIntervalMs: 20,
      children: createElement('span', null, 'ready'),
    }),
  )
  await new Promise((resolve) => setTimeout(resolve, 50))
  root.unmount()
  host.remove()
  return sink.events.find((entry) => entry.event === '$navigation') as Record<string, unknown> | undefined
}

describe('FoggleProvider privacy.redact forwarding', () => {
  it('strips the user envelope field when privacy.redact lists user', async () => {
    const event = await navigationEvent(['user'])
    expect(event).toBeDefined()
    expect(event?.user).toBeUndefined()
    expect(event?.redacted).toEqual(expect.arrayContaining(['user']))
  })

  it('strips a listed property key from the navigation envelope', async () => {
    const event = await navigationEvent(['profile'])
    expect(event).toBeDefined()
    expect((event?.properties as Record<string, unknown> | undefined)?.profile).toBeUndefined()
    expect(event?.redacted).toEqual(expect.arrayContaining(['profile']))
  })

  it('keeps anon on the emitted event when anonymous consent is on and anon is not redacted', async () => {
    const event = await navigationEvent(['url.query'])
    expect(event).toBeDefined()
    expect(typeof event?.anon).toBe('string')
    expect((event?.anon as string).length).toBeGreaterThan(0)
  })

  it('strips anon from the emitted event when privacy.redact lists anon', async () => {
    const event = await navigationEvent(['anon'])
    expect(event).toBeDefined()
    expect(event?.anon).toBeUndefined()
    expect(event?.redacted).toEqual(expect.arrayContaining(['anon']))
  })
})
