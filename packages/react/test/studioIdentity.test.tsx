/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FoggleEvent } from '@foggle/core'
import { DemoExperience } from '../../../demo/src/experience'
import type { CloudConfig } from '../../../demo/src/cloudConfig'
import { useLiveDemo } from '../../../demo/src/useLiveDemo'

const LIVE: CloudConfig = {
  ingestUrl: 'https://ingest.example.test/v1/events',
  writeKey: 'test-write-key',
  apiUrl: 'https://api.example.test',
  cognitoDomain: 'https://cognito.example.test',
  clientId: 'test-client',
  projectId: '',
}

function StudioApp() {
  const controller = useLiveDemo()
  return createElement(DemoExperience, {
    controller,
    cloudConfig: LIVE,
    showInspector: false,
  })
}

function postedEvents(fetchImpl: ReturnType<typeof vi.fn>): readonly FoggleEvent[] {
  return fetchImpl.mock.calls.flatMap((call) => {
    const init = call[1] as RequestInit | undefined
    if (init?.body === undefined) return []
    const parsed = JSON.parse(String(init.body)) as { events?: FoggleEvent[] }
    return parsed.events ?? []
  })
}

describe('Studio cloudSink identity stitching', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('posts anon-only traffic when consent is on and never sends user or userSig', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"accepted":1}', { status: 202 }))
    vi.stubGlobal('fetch', fetchImpl)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    root.render(createElement(StudioApp))
    await new Promise((resolve) => setTimeout(resolve, 800))
    try {
      const events = postedEvents(fetchImpl)
      expect(events.length).toBeGreaterThan(0)
      expect(
        events.every((event) => typeof event.anon === 'string' && event.anon.startsWith('a_')),
      ).toBe(true)
      expect(events.every((event) => event.user === undefined)).toBe(true)
      expect(events.every((event) => event.userSig === undefined)).toBe(true)
      expect(fetchImpl.mock.calls.every((call) => String(call[0]) === LIVE.ingestUrl)).toBe(true)
    } finally {
      root.unmount()
      host.remove()
    }
  })
})
