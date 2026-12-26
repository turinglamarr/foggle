import type { PkceSession } from './pkce.js'
import { statesMatch } from './pkce.js'

export const PKCE_STORAGE_KEY = 'foggle:pkce:v1'
export const PKCE_CODE_KEY = 'foggle:pkce-code:v1'

export interface PendingAuthCode {
  readonly code: string
  readonly state: string
}

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function savePkceSession(session: PkceSession): void {
  sessionStore()?.setItem(PKCE_STORAGE_KEY, JSON.stringify(session))
}

export function readPkceSession(): PkceSession | null {
  const raw = sessionStore()?.getItem(PKCE_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PkceSession>
    if (typeof parsed.state !== 'string' || typeof parsed.verifier !== 'string') return null
    return {
      state: parsed.state,
      verifier: parsed.verifier,
      returnTo: typeof parsed.returnTo === 'string' ? parsed.returnTo : '/studio/',
    }
  } catch {
    return null
  }
}

export function savePendingAuthCode(pending: PendingAuthCode): void {
  sessionStore()?.setItem(PKCE_CODE_KEY, JSON.stringify(pending))
}

export function readPendingAuthCode(): PendingAuthCode | null {
  const raw = sessionStore()?.getItem(PKCE_CODE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PendingAuthCode>
    if (typeof parsed.code !== 'string' || typeof parsed.state !== 'string') return null
    return { code: parsed.code, state: parsed.state }
  } catch {
    return null
  }
}

export function clearPkceStorage(): void {
  const store = sessionStore()
  store?.removeItem(PKCE_STORAGE_KEY)
  store?.removeItem(PKCE_CODE_KEY)
}

export function acceptCallbackState(session: PkceSession | null, state: string): boolean {
  if (session === null) return false
  return statesMatch(session.state, state)
}
