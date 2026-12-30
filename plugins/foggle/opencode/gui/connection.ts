export const PRODUCTION_FOGGLE_MCP_SERVER_URL = 'https://mcp.foggle.turinglamarr.xyz/mcp'
export const FOGGLE_MCP_SERVER_URL_OPTION = 'foggleMcpServerUrl'

function nonEmptyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

export function displayedFoggleMcpServerUrl(pluginOptions: Readonly<Record<string, unknown>>): string {
  return nonEmptyText(pluginOptions[FOGGLE_MCP_SERVER_URL_OPTION]) ?? PRODUCTION_FOGGLE_MCP_SERVER_URL
}

export function foggleConnectionDialogLines(pluginOptions: Readonly<Record<string, unknown>>): readonly string[] {
  const displayedUrl = displayedFoggleMcpServerUrl(pluginOptions)
  return [
    'MCP server: foggle',
    `Configured URL: ${displayedUrl}`,
    `This is the plugin option ${FOGGLE_MCP_SERVER_URL_OPTION} when it is set, otherwise the production default ${PRODUCTION_FOGGLE_MCP_SERVER_URL}.`,
    `The plugin option ${FOGGLE_MCP_SERVER_URL_OPTION} overrides the production default. An explicit mcp.servers.foggle entry still wins over every other source. Open /mcps to see the live server and whether foggle needs sign-in.`,
  ]
}
