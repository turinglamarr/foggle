const registeredIngestEndpoints = new Set<string>()
const PATH_ONLY_BASE = 'http://relative.invalid'

export function parseDependencyUrl(rawUrl: string, baseUrl?: string): URL | undefined {
  try {
    const parsed = new URL(rawUrl, baseUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : undefined
  } catch {
    return undefined
  }
}

function documentBaseUrl(): string | undefined {
  return typeof document === 'undefined' ? undefined : document.baseURI
}

function ingestEndpointKey(endpoint: string): string | undefined {
  const resolved = parseDependencyUrl(endpoint, documentBaseUrl())
  if (resolved !== undefined) return resolved.origin + resolved.pathname
  return parseDependencyUrl(endpoint, PATH_ONLY_BASE)?.pathname
}

export function registerIngestEndpoint(endpoint: string): void {
  const key = ingestEndpointKey(endpoint)
  if (key !== undefined) registeredIngestEndpoints.add(key)
}

export function isRegisteredIngestEndpoint(url: URL): boolean {
  return registeredIngestEndpoints.has(url.origin + url.pathname) || registeredIngestEndpoints.has(url.pathname)
}
