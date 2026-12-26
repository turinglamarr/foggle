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

export function cloudConfigFromDefines(): CloudConfig {
  return {
    ingestUrl: readText(typeof __FOGGLE_INGEST_URL__ === 'string' ? __FOGGLE_INGEST_URL__ : ''),
    writeKey: readText(typeof __FOGGLE_WRITE_KEY__ === 'string' ? __FOGGLE_WRITE_KEY__ : ''),
    apiUrl: readText(typeof __FOGGLE_API_URL__ === 'string' ? __FOGGLE_API_URL__ : ''),
    cognitoDomain: readText(typeof __FOGGLE_COGNITO_DOMAIN__ === 'string' ? __FOGGLE_COGNITO_DOMAIN__ : ''),
    clientId: readText(typeof __FOGGLE_CLIENT_ID__ === 'string' ? __FOGGLE_CLIENT_ID__ : ''),
    projectId: readText(typeof __FOGGLE_PROJECT_ID__ === 'string' ? __FOGGLE_PROJECT_ID__ : ''),
  }
}

export function parseCloudConfig(raw: unknown): CloudConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  return {
    ingestUrl: readText(record.ingestUrl),
    writeKey: readText(record.writeKey),
    apiUrl: readText(record.apiUrl),
    cognitoDomain: readText(record.cognitoDomain),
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
): Promise<CloudConfig> {
  const defined = cloudConfigFromDefines()
  try {
    const response = await fetchImpl(configUrl, { cache: 'no-store' })
    if (!response.ok) return defined
    const parsed = parseCloudConfig(await response.json())
    return mergeCloudConfig(defined, parsed)
  } catch {
    return defined
  }
}
