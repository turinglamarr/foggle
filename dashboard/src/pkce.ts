const PKCE_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'
const STATE_BYTES = 32
const VERIFIER_BYTES = 64

export interface PkceSession {
  readonly state: string
  readonly verifier: string
  readonly returnTo: string
}

export interface AuthorizeParams {
  readonly cognitoDomain: string
  readonly clientId: string
  readonly redirectUri: string
  readonly state: string
  readonly challenge: string
}

function bytesToUrlSafe(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => PKCE_CHARSET[value % PKCE_CHARSET.length]).join('')
}

export function randomUrlSafe(byteLength: number, randomBytes: (size: number) => Uint8Array = defaultRandomBytes): string {
  return bytesToUrlSafe(randomBytes(byteLength))
}

function defaultRandomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return bytes
}

export function createPkceSession(
  returnTo: string,
  randomBytes: (size: number) => Uint8Array = defaultRandomBytes,
): PkceSession {
  return {
    state: randomUrlSafe(STATE_BYTES, randomBytes),
    verifier: randomUrlSafe(VERIFIER_BYTES, randomBytes),
    returnTo,
  }
}

function base64Url(bytes: ArrayBuffer): string {
  const binary = Array.from(new Uint8Array(bytes), (value) => String.fromCharCode(value)).join('')
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export async function s256Challenge(
  verifier: string,
  digest: (algorithm: AlgorithmIdentifier, data: BufferSource) => Promise<ArrayBuffer> = (algorithm, data) =>
    crypto.subtle.digest(algorithm, data),
): Promise<string> {
  const encoded = new TextEncoder().encode(verifier)
  const hashed = await digest('SHA-256', encoded)
  return base64Url(hashed)
}

export function authorizeUrl(params: AuthorizeParams): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    scope: 'openid email profile',
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
    state: params.state,
  })
  return `${params.cognitoDomain.replace(/\/$/, '')}/oauth2/authorize?${query.toString()}`
}

export function tokenRequestBody(input: {
  readonly clientId: string
  readonly redirectUri: string
  readonly code: string
  readonly verifier: string
}): string {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    code: input.code,
    code_verifier: input.verifier,
  }).toString()
}

export function logoutUrl(cognitoDomain: string, clientId: string, origin: string): string {
  return `${cognitoDomain.replace(/\/$/, '')}/logout?client_id=${encodeURIComponent(clientId)}&logout_uri=${encodeURIComponent(origin)}`
}

export function callbackRedirectUri(origin: string): string {
  return `${origin}/auth/callback`
}

export function statesMatch(expected: string, actual: string): boolean {
  return expected.length > 0 && expected === actual
}
