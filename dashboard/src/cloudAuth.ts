import type { CloudConfig } from '../../demo/src/cloudConfig.js'
import { authReady } from '../../demo/src/cloudConfig.js'
import { savePkceSession, clearPkceStorage, readPendingAuthCode, readPkceSession } from './cloudSession.js'
import {
  authorizeUrl,
  callbackRedirectUri,
  createPkceSession,
  logoutUrl,
  s256Challenge,
  tokenRequestBody,
} from './pkce.js'

export interface TokenExchangeResult {
  readonly ok: boolean
  readonly accessToken: string
  readonly error: string
}

function readAccessToken(raw: unknown): string {
  if (typeof raw !== 'object' || raw === null) return ''
  const token = (raw as { access_token?: unknown }).access_token
  return typeof token === 'string' ? token : ''
}

export async function exchangeAccessToken(input: {
  readonly config: CloudConfig
  readonly origin: string
  readonly code: string
  readonly verifier: string
  readonly fetchImpl?: typeof fetch
}): Promise<TokenExchangeResult> {
  const fetchImpl = input.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(`${input.config.cognitoDomain.replace(/\/$/, '')}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: tokenRequestBody({
        clientId: input.config.clientId,
        redirectUri: callbackRedirectUri(input.origin),
        code: input.code,
        verifier: input.verifier,
      }),
    })
    if (!response.ok) {
      return { ok: false, accessToken: '', error: `Token exchange failed (${response.status})` }
    }
    const accessToken = readAccessToken(await response.json())
    if (accessToken.length === 0) {
      return { ok: false, accessToken: '', error: 'Token exchange returned no access token' }
    }
    return { ok: true, accessToken, error: '' }
  } catch {
    return { ok: false, accessToken: '', error: 'Token exchange failed' }
  }
}

export async function completePendingSignIn(input: {
  readonly config: CloudConfig
  readonly origin: string
  readonly fetchImpl?: typeof fetch
}): Promise<TokenExchangeResult | null> {
  if (!authReady(input.config)) {
    clearPkceStorage()
    return null
  }
  const pending = readPendingAuthCode()
  const session = readPkceSession()
  if (pending !== null && session === null) {
    clearPkceStorage()
    return null
  }
  if (pending === null || session === null) return null
  if (pending.state !== session.state) {
    clearPkceStorage()
    return { ok: false, accessToken: '', error: 'Sign-in state did not match' }
  }
  const result = await exchangeAccessToken({
    config: input.config,
    origin: input.origin,
    code: pending.code,
    verifier: session.verifier,
    fetchImpl: input.fetchImpl,
  })
  clearPkceStorage()
  return result
}

export async function startHostedUiSignIn(config: CloudConfig, origin: string): Promise<void> {
  const session = createPkceSession('/studio/')
  savePkceSession(session)
  const challenge = await s256Challenge(session.verifier)
  window.location.assign(
    authorizeUrl({
      cognitoDomain: config.cognitoDomain,
      clientId: config.clientId,
      redirectUri: callbackRedirectUri(origin),
      state: session.state,
      challenge,
    }),
  )
}

export function hostedUiLogoutUrl(config: CloudConfig, origin: string): string {
  return logoutUrl(config.cognitoDomain, config.clientId, origin)
}
