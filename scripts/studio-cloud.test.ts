import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  authReady,
  cloudConfigFromDefines,
  ingestReady,
  isAllowedCloudUrl,
  loadCloudConfig,
  mergeCloudConfig,
  parseCloudConfig,
} from '../demo/src/cloudConfig.ts'
import { CloudGlobalView, cloudUiStatus } from '../dashboard/src/CloudGlobalView.tsx'
import {
  fetchRollups,
  parseRollupReadData,
  publicStudioRollupsUrl,
  suggestionsFromRollups,
} from '../dashboard/src/rollups.ts'

const EMPTY = {
  ingestUrl: '',
  writeKey: '',
  apiUrl: '',
  cognitoDomain: '',
  clientId: '',
  projectId: '',
}

const LIVE = {
  ingestUrl: 'https://ingest.example.test/',
  writeKey: 'test-write-key',
  apiUrl: 'https://api.example.test',
  cognitoDomain: 'https://cognito.example.test',
  clientId: 'test-client',
  projectId: '',
}

const API_ONLY = {
  ...EMPTY,
  apiUrl: 'https://api.example.test',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('cloud config', () => {
  it('treats empty ingest or auth fields as offline', () => {
    expect(ingestReady(EMPTY)).toBe(false)
    expect(authReady(EMPTY)).toBe(false)
    expect(ingestReady(LIVE)).toBe(true)
    expect(authReady(LIVE)).toBe(true)
  })

  it('parses and merges cloud-config.json over empty defines', () => {
    const parsed = parseCloudConfig({
      ingestUrl: LIVE.ingestUrl,
      writeKey: LIVE.writeKey,
      apiUrl: LIVE.apiUrl,
      cognitoDomain: LIVE.cognitoDomain,
      clientId: LIVE.clientId,
      projectId: 'proj_abc',
    })
    expect(parsed?.projectId).toBe('proj_abc')
    expect(mergeCloudConfig(EMPTY, parsed).writeKey).toBe(LIVE.writeKey)
    expect(parseCloudConfig(null)).toBeNull()
  })

  it('keeps https cloud URLs and blanks javascript, data, and remote http URLs', () => {
    expect(isAllowedCloudUrl('https://api.example.test')).toBe(true)
    expect(isAllowedCloudUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedCloudUrl('data:text/plain,hi')).toBe(false)
    expect(isAllowedCloudUrl('http://evil.example.test')).toBe(false)
    expect(isAllowedCloudUrl('http://localhost:5174', true)).toBe(true)
    expect(isAllowedCloudUrl('http://127.0.0.1:5174', true)).toBe(true)
    expect(isAllowedCloudUrl('http://evil.example.test', true)).toBe(false)
    const parsed = parseCloudConfig(
      {
        ingestUrl: 'javascript:alert(1)',
        writeKey: LIVE.writeKey,
        apiUrl: 'http://evil.example.test',
        cognitoDomain: 'data:text/html,hi',
        clientId: LIVE.clientId,
        projectId: '',
      },
      false,
    )
    expect(parsed).toEqual({
      ingestUrl: '',
      writeKey: LIVE.writeKey,
      apiUrl: '',
      cognitoDomain: '',
      clientId: LIVE.clientId,
      projectId: '',
    })
  })

  it('loads cloud-config.json and keeps an empty projectId for membership rollups', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ ...LIVE, projectId: '' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch
    await expect(loadCloudConfig(fetchImpl, './cloud-config.json', false)).resolves.toEqual({
      ...LIVE,
      projectId: '',
    })
    expect(fetchImpl).toHaveBeenCalledWith('./cloud-config.json', { cache: 'no-store' })
  })

  it('falls back to baked defines when cloud-config.json is not readable', async () => {
    const fetchImpl = vi.fn(async () => new Response('denied', { status: 403 })) as unknown as typeof fetch
    await expect(loadCloudConfig(fetchImpl, './cloud-config.json', false)).resolves.toEqual(
      cloudConfigFromDefines(false),
    )
  })
})

describe('public rollup reads and suggestions', () => {
  const sample = {
    projectId: 'proj_689b3f8250db7522838c60b9f1525cea',
    startDate: '2026-12-20',
    endDate: '2026-12-26',
    rollups: [
      {
        date: '2026-12-26',
        metric: 'kind',
        dimension: 'impression',
        counts: 4,
        uniqueUsers: 2,
        minUsers: 2,
        updatedAt: 1_767_000_000_000,
      },
      {
        date: '2026-12-26',
        metric: 'widget',
        dimension: 'wallet.balance',
        counts: 8,
        uniqueUsers: 2,
        minUsers: 2,
        updatedAt: 1_767_000_100_000,
      },
    ],
    truncated: false,
  }

  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }

  it('builds the public studio-demo rollups URL with days=7 by default', () => {
    expect(publicStudioRollupsUrl(LIVE.apiUrl)).toBe(
      'https://api.example.test/v1/public/studio-demo/rollups?days=7',
    )
    expect(publicStudioRollupsUrl('https://api.example.test/', 14)).toBe(
      'https://api.example.test/v1/public/studio-demo/rollups?days=14',
    )
  })

  it('requests the public endpoint with no Authorization header and no projectId, and parses the payload', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(sample))

    const result = await fetchRollups({
      apiUrl: LIVE.apiUrl,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(result).toEqual({ ok: true, data: { ...sample, truncated: false } })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [requestedUrl, requestInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit | undefined]
    expect(requestedUrl).toBe('https://api.example.test/v1/public/studio-demo/rollups?days=7')
    expect(new URL(requestedUrl).searchParams.has('projectId')).toBe(false)
    const headerNames = [...new Headers(requestInit?.headers).keys()]
    expect(headerNames).not.toContain('authorization')
    expect(requestInit?.method ?? 'GET').toBe('GET')
  })

  it('bypasses the browser cache so Refresh reads fresh public totals', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(sample))
    const abort = new AbortController()
    await fetchRollups({
      apiUrl: LIVE.apiUrl,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      signal: abort.signal,
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.example.test/v1/public/studio-demo/rollups?days=7',
      { cache: 'no-store', signal: abort.signal },
    )
  })

  it('passes an explicit days value through to the public endpoint', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(sample))
    await fetchRollups({ apiUrl: LIVE.apiUrl, days: 30, fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://api.example.test/v1/public/studio-demo/rollups?days=30',
    ])
  })

  it('returns the parsed shape with projectId, startDate, endDate, rollups, and truncated', () => {
    expect(parseRollupReadData({ ...sample, truncated: true })).toEqual({ ...sample, truncated: true })
    expect(parseRollupReadData(sample)?.rollups).toHaveLength(2)
  })

  it('reports the status on a failed read and a parse error on a malformed body', async () => {
    const failingFetch = vi.fn(async () => new Response('no', { status: 503 })) as unknown as typeof fetch
    const malformedFetch = vi.fn(async () => jsonResponse({ nope: true })) as unknown as typeof fetch
    await expect(fetchRollups({ apiUrl: LIVE.apiUrl, fetchImpl: failingFetch })).resolves.toEqual({
      ok: false,
      status: 503,
      error: 'Foggle Cloud couldn’t return the public sample data (error 503). Try Refresh in a moment.',
    })
    await expect(fetchRollups({ apiUrl: LIVE.apiUrl, fetchImpl: malformedFetch })).resolves.toMatchObject({
      ok: false,
    })
  })

  it('derives suggestions from rollup rows with pure rules', () => {
    const parsed = parseRollupReadData(sample)
    expect(parsed).not.toBeNull()
    if (parsed === null) return
    const suggestions = suggestionsFromRollups(parsed)
    expect(suggestions.some((item) => item.title.includes('Keep measuring'))).toBe(true)
    expect(suggestionsFromRollups({ ...sample, rollups: [] })[0]?.priority).toBe('high')
  })

  it('writes every suggestion in plain English with no pipeline jargon', () => {
    const parsed = parseRollupReadData(sample)
    const busySample = parseRollupReadData({
      ...sample,
      rollups: sample.rollups.map((row) => ({ ...row, counts: 40 })),
    })
    const allSuggestions = [
      ...suggestionsFromRollups({ ...sample, rollups: [] }),
      ...(parsed === null ? [] : suggestionsFromRollups(parsed)),
      ...(busySample === null ? [] : suggestionsFromRollups(busySample)),
    ]
    expect(allSuggestions.length).toBeGreaterThan(2)
    allSuggestions.forEach((suggestion) => {
      expect(`${suggestion.title} ${suggestion.detail}`).not.toMatch(
        /dailyrollups|firehose|ingest|api url|dev backend|sign-in|sign in|cognito|rollup/i,
      )
    })
  })

  it('gates UI states on apiUrl only, with no signed-out state', () => {
    expect(cloudUiStatus({ config: EMPTY, loading: false, error: '', data: null })).toBe('offline')
    expect(cloudUiStatus({ config: API_ONLY, loading: true, error: '', data: null })).toBe('loading')
    expect(cloudUiStatus({ config: API_ONLY, loading: false, error: '', data: null })).toBe('loading')
    expect(
      cloudUiStatus({ config: API_ONLY, loading: false, error: '', data: parseRollupReadData(sample) }),
    ).toBe('live')
    expect(
      cloudUiStatus({ config: LIVE, loading: false, error: 'Foggle Cloud couldn’t return the public sample data (error 503). Try Refresh in a moment.', data: null }),
    ).toBe('error')
  })
})

describe('CloudGlobalView markup', () => {
  const data = parseRollupReadData({
    projectId: 'proj_public',
    startDate: '2026-12-20',
    endDate: '2026-12-26',
    rollups: [
      {
        date: '2026-12-26',
        metric: 'widget',
        dimension: 'wallet.balance',
        counts: 8,
        uniqueUsers: 2,
        minUsers: 2,
        updatedAt: 1_767_000_100_000,
      },
    ],
    truncated: false,
  })

  const BANNED_GLOBAL_COPY =
    /dailyrollups|firehose|ingest|api url|proj_|project|dev backend|sign-in|sign in|sign out|cognito|rollup|updatedat|fixture/i

  function renderGlobal(input: {
    readonly config: typeof EMPTY
    readonly loading?: boolean
    readonly error?: string
    readonly data?: typeof data
  }): string {
    return renderToStaticMarkup(
      CloudGlobalView({
        config: input.config,
        loading: input.loading ?? false,
        error: input.error ?? '',
        data: input.data ?? null,
        onRefresh: () => undefined,
        onUsePersonalized: () => undefined,
      }),
    )
  }

  it('renders live public sample data when only apiUrl is configured, with plain-English copy', () => {
    const markup = renderGlobal({ config: API_ONLY, data })
    expect(markup).toContain('Live public sample data')
    expect(markup).toContain('2026-12-20 to 2026-12-26')
    expect(markup).toContain('Last updated Dec 29, 2025')
    expect(markup).not.toContain('proj_public')
    expect(markup).toContain('wallet.balance')
    expect(markup).toContain('Refresh')
    expect(markup).not.toMatch(BANNED_GLOBAL_COPY)
  })

  it('renders the error state with Refresh and no sign-out', () => {
    const markup = renderGlobal({
      config: LIVE,
      error: 'Foggle Cloud couldn’t return the public sample data (error 503). Try Refresh in a moment.',
    })
    expect(markup).toContain('Couldn’t load public sample data')
    expect(markup).toContain('Try Refresh in a moment.')
    expect(markup).not.toMatch(BANNED_GLOBAL_COPY)
  })

  it('renders offline copy without Cognito or sign-in when apiUrl is not set', () => {
    const markup = renderGlobal({ config: EMPTY })
    expect(markup).toContain('Global is offline')
    expect(markup).toContain('Global isn’t connected in this build yet')
    expect(markup).not.toMatch(BANNED_GLOBAL_COPY)
  })
})
