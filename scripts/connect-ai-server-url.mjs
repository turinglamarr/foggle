// Single source for the Foggle server URL shown in the "Choose your AI"
// picker. site/index.html ships the development default so it stays valid on
// its own; `pnpm site:build` swaps in FOGGLE_MCP_SERVER_URL when it is set.

export const DEFAULT_FOGGLE_MCP_SERVER_URL = 'https://mcp.dev.foggle.turinglamarr.xyz/mcp'

const MAX_FOGGLE_MCP_SERVER_URL_LENGTH = 256
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/
const ALLOWED_SERVER_URL_PATTERN = /^[A-Za-z0-9:/._-]+$/
const IPV4_LITERAL_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6_OR_BRACKETED_HOST_PATTERN = /[:[\]]/

const parseServerUrl = (trimmedUrl) => {
  try {
    return new URL(trimmedUrl)
  } catch {
    throw new Error(`Invalid FOGGLE_MCP_SERVER_URL: could not parse "${trimmedUrl}" as a URL`)
  }
}

const isDisallowedHostname = (hostname) => {
  const normalizedHostname = hostname.toLowerCase()
  if (normalizedHostname === '' || normalizedHostname === 'localhost' || normalizedHostname.endsWith('.localhost')) {
    return true
  }
  if (IPV4_LITERAL_PATTERN.test(normalizedHostname) || IPV6_OR_BRACKETED_HOST_PATTERN.test(normalizedHostname)) {
    return true
  }
  return !normalizedHostname.includes('.')
}

export function validateFoggleMcpServerUrl(rawServerUrl) {
  if (typeof rawServerUrl !== 'string') {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: value must be a string')
  }
  if (CONTROL_CHARACTER_PATTERN.test(rawServerUrl)) {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: control characters are not allowed')
  }
  const trimmedUrl = rawServerUrl.trim()
  if (trimmedUrl === '') {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: value must not be empty')
  }
  if (trimmedUrl.length > MAX_FOGGLE_MCP_SERVER_URL_LENGTH) {
    throw new Error(`Invalid FOGGLE_MCP_SERVER_URL: length ${trimmedUrl.length} exceeds ${MAX_FOGGLE_MCP_SERVER_URL_LENGTH} characters`)
  }
  if (!ALLOWED_SERVER_URL_PATTERN.test(trimmedUrl)) {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: contains disallowed characters')
  }
  const parsedUrl = parseServerUrl(trimmedUrl)
  if (parsedUrl.protocol !== 'https:') {
    throw new Error(`Invalid FOGGLE_MCP_SERVER_URL: protocol must be https: (got ${parsedUrl.protocol})`)
  }
  if (parsedUrl.username !== '' || parsedUrl.password !== '') {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: userinfo is not allowed')
  }
  if (parsedUrl.search !== '' || parsedUrl.hash !== '') {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: query strings and fragments are not allowed')
  }
  if (isDisallowedHostname(parsedUrl.hostname)) {
    throw new Error(`Invalid FOGGLE_MCP_SERVER_URL: hostname "${parsedUrl.hostname}" is not an allowed public DNS host`)
  }
  return trimmedUrl
}

export function resolveFoggleMcpServerUrl(environment = process.env) {
  const rawConfiguredUrl = environment.FOGGLE_MCP_SERVER_URL
  if (rawConfiguredUrl === undefined) return DEFAULT_FOGGLE_MCP_SERVER_URL
  if (CONTROL_CHARACTER_PATTERN.test(rawConfiguredUrl)) {
    throw new Error('Invalid FOGGLE_MCP_SERVER_URL: control characters are not allowed')
  }
  const configuredUrl = rawConfiguredUrl.trim()
  return configuredUrl === '' ? DEFAULT_FOGGLE_MCP_SERVER_URL : validateFoggleMcpServerUrl(configuredUrl)
}

export function cursorInstallDeeplink(serverUrl) {
  const encodedConfig = Buffer.from(JSON.stringify({ url: serverUrl }), 'utf8').toString('base64')
  return 'cursor://anysphere.cursor-deeplink/mcp/install?name=foggle&config=' + encodeURIComponent(encodedConfig)
}

export function claudeConnectorPrefillLink(serverUrl) {
  return (
    'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Foggle&connectorUrl=' +
    encodeURIComponent(serverUrl)
  )
}

// The visible URLs split the scheme and host into separate spans for syntax
// colour, so the host part is replaced on its own as well.
const serverUrlHost = (serverUrl) => escapeHtmlText(serverUrl.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''))
// Phones wrap the visible server URL at dots and slashes, so each host carries <wbr> break points.
const serverUrlHostWithBreakPoints = (serverUrl) => serverUrlHost(serverUrl).replace(/([./])/g, '$1<wbr>')
const defaultServerUrlHost = () => serverUrlHost(DEFAULT_FOGGLE_MCP_SERVER_URL)

export const escapeHtmlAttribute = (value) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

const escapeHtmlText = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function applyFoggleMcpServerUrl(html, serverUrl) {
  const validatedServerUrl = validateFoggleMcpServerUrl(serverUrl)
  if (validatedServerUrl === DEFAULT_FOGGLE_MCP_SERVER_URL) return html
  const replacements = [
    [escapeHtmlAttribute(cursorInstallDeeplink(DEFAULT_FOGGLE_MCP_SERVER_URL)), escapeHtmlAttribute(cursorInstallDeeplink(validatedServerUrl))],
    [escapeHtmlAttribute(claudeConnectorPrefillLink(DEFAULT_FOGGLE_MCP_SERVER_URL)), escapeHtmlAttribute(claudeConnectorPrefillLink(validatedServerUrl))],
    [escapeHtmlText(DEFAULT_FOGGLE_MCP_SERVER_URL), escapeHtmlText(validatedServerUrl)],
    [defaultServerUrlHost(), serverUrlHost(validatedServerUrl)],
    [defaultServerUrlHost().replace(/([./])/g, '$1<wbr>'), serverUrlHostWithBreakPoints(validatedServerUrl)],
  ]
  return replacements.reduce((currentHtml, [defaultValue, configuredValue]) => currentHtml.split(defaultValue).join(configuredValue), html)
}
