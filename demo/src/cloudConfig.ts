export interface CloudConfig {
  readonly ingestUrl: string
  readonly writeKey: string
  readonly apiUrl: string
  readonly cognitoDomain: string
  readonly clientId: string
  readonly projectId: string
}

export const EMPTY_CLOUD_CONFIG: CloudConfig = {
  ingestUrl: '',
  writeKey: '',
  apiUrl: '',
  cognitoDomain: '',
  clientId: '',
  projectId: '',
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1'
}

export function runtimeAllowsInsecureLocalhost(): boolean {
  if (typeof window === 'undefined') return false
  return isLoopbackHost(window.location.hostname)
}

export function isAllowedCloudUrl(value: string, allowInsecureLocalhost = false): boolean {
  if (value.length === 0) return true
  const parsed = parseUrl(value)
  if (parsed === null) return false
  if (parsed.protocol === 'https:') return true
  if (parsed.protocol !== 'http:') return false
  if (!allowInsecureLocalhost) return false
  return isLoopbackHost(parsed.hostname)
}

function sanitizeCloudUrl(value: unknown, allowInsecureLocalhost: boolean): string {
  const text = readText(value)
  if (!isAllowedCloudUrl(text, allowInsecureLocalhost)) return ''
  return text
}

export function cloudConfigFromDefines(
  allowInsecureLocalhost = runtimeAllowsInsecureLocalhost(),
): CloudConfig {
  return {
    ingestUrl: sanitizeCloudUrl(
      typeof __FOGGLE_INGEST_URL__ === 'string' ? __FOGGLE_INGEST_URL__ : '',
      allowInsecureLocalhost,
    ),
    writeKey: readText(typeof __FOGGLE_WRITE_KEY__ === 'string' ? __FOGGLE_WRITE_KEY__ : ''),
    apiUrl: sanitizeCloudUrl(
      typeof __FOGGLE_API_URL__ === 'string' ? __FOGGLE_API_URL__ : '',
      allowInsecureLocalhost,
    ),
    cognitoDomain: sanitizeCloudUrl(
      typeof __FOGGLE_COGNITO_DOMAIN__ === 'string' ? __FOGGLE_COGNITO_DOMAIN__ : '',
      allowInsecureLocalhost,
    ),
    clientId: readText(typeof __FOGGLE_CLIENT_ID__ === 'string' ? __FOGGLE_CLIENT_ID__ : ''),
    projectId: readText(typeof __FOGGLE_PROJECT_ID__ === 'string' ? __FOGGLE_PROJECT_ID__ : ''),
  }
}

export function parseCloudConfig(
  raw: unknown,
  allowInsecureLocalhost = runtimeAllowsInsecureLocalhost(),
): CloudConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  return {
    ingestUrl: sanitizeCloudUrl(record.ingestUrl, allowInsecureLocalhost),
    writeKey: readText(record.writeKey),
    apiUrl: sanitizeCloudUrl(record.apiUrl, allowInsecureLocalhost),
    cognitoDomain: sanitizeCloudUrl(record.cognitoDomain, allowInsecureLocalhost),
    clientId: readText(record.clientId),
    projectId: readText(record.projectId),
  }
}

export function mergeCloudConfig(base: CloudConfig, overlay: CloudConfig | null): CloudConfig {
  if (overlay === null) return base
  return {
    ingestUrl: overlay.ingestUrl || base.ingestUrl,
    writeKey: overlay.writeKey || base.writeKey,
    apiUrl: overlay.apiUrl || base.apiUrl,
    cognitoDomain: overlay.cognitoDomain || base.cognitoDomain,
    clientId: overlay.clientId || base.clientId,
    projectId: overlay.projectId || base.projectId,
  }
}

export function ingestReady(config: CloudConfig): boolean {
  return config.ingestUrl.length > 0 && config.writeKey.length > 0
}

export function authReady(config: CloudConfig): boolean {
  return config.apiUrl.length > 0 && config.cognitoDomain.length > 0 && config.clientId.length > 0
}

export async function loadCloudConfig(
  fetchImpl: typeof fetch = fetch,
  configUrl = './cloud-config.json',
  allowInsecureLocalhost = runtimeAllowsInsecureLocalhost(),
): Promise<CloudConfig> {
  const defined = cloudConfigFromDefines(allowInsecureLocalhost)
  try {
    const response = await fetchImpl(configUrl, { cache: 'no-store' })
    if (!response.ok) return defined
    const parsed = parseCloudConfig(await response.json(), allowInsecureLocalhost)
    return mergeCloudConfig(defined, parsed)
  } catch {
    return defined
  }
}
