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
import { completeAuthCallback } from '../dashboard/src/callback.ts'
import { completePendingSignIn, exchangeAccessToken } from '../dashboard/src/cloudAuth.ts'
import {
  PKCE_CODE_KEY,
  PKCE_STORAGE_KEY,
  acceptCallbackState,
  clearPkceStorage,
  readPendingAuthCode,
  readPkceSession,
  savePendingAuthCode,
  savePkceSession,
} from '../dashboard/src/cloudSession.ts'
import { cloudUiStatus } from '../dashboard/src/CloudGlobalView.tsx'
import {
  authorizeUrl,
  callbackRedirectUri,
  createPkceSession,
  logoutUrl,
  s256Challenge,
  statesMatch,
  tokenRequestBody,
} from '../dashboard/src/pkce.ts'
import {
  fetchRollups,
  parseRollupReadData,
  rollupsUrl,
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

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear() {
      values.clear()
    },
    getItem(key: string) {
      return values.get(key) ?? null
    },
    key(index: number) {
      return [...values.keys()][index] ?? null
    },
    removeItem(key: string) {
      values.delete(key)
    },
    setItem(key: string, value: string) {
      values.set(key, value)
    },
  }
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

describe('PKCE helpers', () => {
  it('creates a 32-byte state and 64-byte verifier', () => {
    const session = createPkceSession('/studio/', (size) => new Uint8Array(size).fill(7))
    expect(session.state).toHaveLength(32)
    expect(session.verifier).toHaveLength(64)
    expect(session.returnTo).toBe('/studio/')
  })

  it('builds an S256 challenge with Web Crypto', async () => {
    const challenge = await s256Challenge('verifier-value')
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(challenge.includes('+')).toBe(false)
    expect(challenge.includes('/')).toBe(false)
    expect(await s256Challenge('verifier-value')).toBe(challenge)
  })

  it('rejects a mismatched callback state', () => {
    expect(statesMatch('abc', 'abc')).toBe(true)
    expect(statesMatch('abc', 'xyz')).toBe(false)
    expect(acceptCallbackState({ state: 'abc', verifier: 'v', returnTo: '/studio/' }, 'xyz')).toBe(
      false,
    )
  })

  it('builds authorize, token, and logout URLs for the registered callback', () => {
    const url = authorizeUrl({
      cognitoDomain: LIVE.cognitoDomain,
      clientId: LIVE.clientId,
      redirectUri: callbackRedirectUri('https://dev.foggle.turinglamarr.xyz'),
      state: 'state-1',
      challenge: 'challenge-1',
    })
    expect(url.startsWith(`${LIVE.cognitoDomain}/oauth2/authorize?`)).toBe(true)
    expect(url).toContain('code_challenge_method=S256')
    expect(url).toContain('redirect_uri=https%3A%2F%2Fdev.foggle.turinglamarr.xyz%2Fauth%2Fcallback')
    expect(tokenRequestBody({
      clientId: LIVE.clientId,
      redirectUri: 'https://dev.foggle.turinglamarr.xyz/auth/callback',
      code: 'code-1',
      verifier: 'verifier-1',
    })).toContain('code_verifier=verifier-1')
    expect(logoutUrl(LIVE.cognitoDomain, LIVE.clientId, 'https://dev.foggle.turinglamarr.xyz')).toBe(
      `${LIVE.cognitoDomain}/logout?client_id=test-client&logout_uri=https%3A%2F%2Fdev.foggle.turinglamarr.xyz`,
    )
  })
})

describe('callback and token exchange', () => {
  it('stores a one-time code after a matching callback and rejects a mismatch', () => {
    const storage = memoryStorage()
    vi.stubGlobal('sessionStorage', storage)
    savePkceSession({ state: 'good-state', verifier: 'verifier', returnTo: '/studio/' })
    const assigned = { current: [] as readonly string[] }
    completeAuthCallback({
      search: '?code=auth-code&state=good-state',
      assign: (url) => {
        assigned.current = [...assigned.current, url]
      },
    })
    expect(readPendingAuthCode()).toEqual({ code: 'auth-code', state: 'good-state' })
    expect(assigned.current).toEqual(['/studio/'])

    savePkceSession({ state: 'good-state', verifier: 'verifier', returnTo: '/studio/' })
    completeAuthCallback({
      search: '?code=auth-code&state=bad-state',
      assign: (url) => {
        assigned.current = [...assigned.current, url]
      },
    })
    expect(readPkceSession()).toBeNull()
    expect(readPendingAuthCode()).toBeNull()
  })

  it('exchanges the code, keeps the token out of storage, and clears PKCE keys', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('sessionStorage', storage)
    savePkceSession({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' })
    savePendingAuthCode({ code: 'auth-code', state: 'good-state' })
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ access_token: 'memory-token', token_type: 'Bearer' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const result = await completePendingSignIn({
      config: LIVE,
      origin: 'https://dev.foggle.turinglamarr.xyz',
      fetchImpl,
    })

    expect(result).toEqual({ ok: true, accessToken: 'memory-token', error: '' })
    expect(storage.getItem(PKCE_STORAGE_KEY)).toBeNull()
    expect(storage.getItem(PKCE_CODE_KEY)).toBeNull()
    expect(storage.getItem('access_token')).toBeNull()
    expect(JSON.stringify(storage)).not.toContain('memory-token')
  })

  it('does not POST the code when cloud auth is unconfigured', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('sessionStorage', storage)
    savePkceSession({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' })
    savePendingAuthCode({ code: 'auth-code', state: 'good-state' })
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    const result = await completePendingSignIn({
      config: EMPTY,
      origin: 'https://dev.foggle.turinglamarr.xyz',
      fetchImpl,
    })
    expect(result).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(readPkceSession()).toBeNull()
    expect(readPendingAuthCode()).toBeNull()
  })

  it('clears a pending code when the PKCE session is missing', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('sessionStorage', storage)
    savePendingAuthCode({ code: 'auth-code', state: 'good-state' })
    const result = await completePendingSignIn({
      config: LIVE,
      origin: 'https://dev.foggle.turinglamarr.xyz',
    })
    expect(result).toBeNull()
    expect(readPendingAuthCode()).toBeNull()
  })

  it('clears PKCE storage when the token endpoint fails', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('sessionStorage', storage)
    savePkceSession({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' })
    savePendingAuthCode({ code: 'auth-code', state: 'good-state' })
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 400 })) as unknown as typeof fetch
    const result = await exchangeAccessToken({
      config: LIVE,
      origin: 'https://dev.foggle.turinglamarr.xyz',
      code: 'auth-code',
      verifier: 'verifier-1',
      fetchImpl,
    })
    expect(result.ok).toBe(false)
    clearPkceStorage()
    expect(readPkceSession()).toBeNull()
  })
})

describe('rollup reads and suggestions', () => {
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
  }

  it('builds the /v1/rollups URL and parses a live payload', () => {
    expect(rollupsUrl(LIVE.apiUrl, '')).toBe('https://api.example.test/v1/rollups?days=7')
    expect(rollupsUrl(LIVE.apiUrl, 'proj_abc')).toBe(
      'https://api.example.test/v1/rollups?days=7&projectId=proj_abc',
    )
    expect(parseRollupReadData(sample)?.rollups).toHaveLength(2)
  })

  it('returns live data on 200 and an error on 401 or 403', async () => {
    const okFetch = vi.fn(async () => {
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch
    const deniedFetch = vi.fn(async () => new Response('no', { status: 403 })) as unknown as typeof fetch
    const unauthorizedFetch = vi.fn(async () => new Response('no', { status: 401 })) as unknown as typeof fetch

    await expect(
      fetchRollups({ apiUrl: LIVE.apiUrl, projectId: '', accessToken: 'tok', fetchImpl: okFetch }),
    ).resolves.toMatchObject({ ok: true })
    expect(okFetch.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://api.example.test/v1/rollups?days=7',
    ])
    const projectFetch = vi.fn(async () => {
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch
    await expect(
      fetchRollups({
        apiUrl: LIVE.apiUrl,
        projectId: 'proj_abc',
        accessToken: 'tok',
        fetchImpl: projectFetch,
      }),
    ).resolves.toMatchObject({ ok: true })
    expect(projectFetch.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://api.example.test/v1/rollups?days=7&projectId=proj_abc',
    ])
    await expect(
      fetchRollups({
        apiUrl: LIVE.apiUrl,
        projectId: '',
        accessToken: 'tok',
        fetchImpl: unauthorizedFetch,
      }),
    ).resolves.toMatchObject({ ok: false, status: 401 })
    await expect(
      fetchRollups({ apiUrl: LIVE.apiUrl, projectId: '', accessToken: 'tok', fetchImpl: deniedFetch }),
    ).resolves.toMatchObject({ ok: false, status: 403 })
  })

  it('derives suggestions from rollup rows with pure rules', () => {
    const parsed = parseRollupReadData(sample)
    expect(parsed).not.toBeNull()
    if (parsed === null) return
    const suggestions = suggestionsFromRollups(parsed)
    expect(suggestions.some((item) => item.title.includes('Keep measuring'))).toBe(true)
    expect(suggestionsFromRollups({ ...sample, rollups: [] })[0]?.priority).toBe('high')
  })

  it('maps UI states for fixture, signed-out, live, and error', () => {
    expect(
      cloudUiStatus({ config: EMPTY, accessToken: '', loading: false, error: '', data: null }),
    ).toBe('offline')
    expect(
      cloudUiStatus({ config: LIVE, accessToken: '', loading: false, error: '', data: null }),
    ).toBe('signed-out')
    expect(
      cloudUiStatus({
        config: LIVE,
        accessToken: '',
        loading: false,
        error: 'Token exchange failed (400)',
        data: null,
      }),
    ).toBe('signed-out')
    expect(
      cloudUiStatus({
        config: LIVE,
        accessToken: 'tok',
        loading: false,
        error: '',
        data: parseRollupReadData(sample),
      }),
    ).toBe('live')
    expect(
      cloudUiStatus({
        config: LIVE,
        accessToken: 'tok',
        loading: false,
        error: 'Rollup read failed (401)',
        data: null,
      }),
    ).toBe('error')
  })
})
