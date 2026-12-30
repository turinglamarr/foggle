import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PLUGIN_DIRECTORY = 'plugins/foggle'
export const PRODUCTION_MCP_SERVER_URL = 'https://mcp.foggle.turinglamarr.xyz/mcp'
export const ALLOWED_PLUGIN_HOSTS = ['foggle.turinglamarr.xyz', 'mcp.foggle.turinglamarr.xyz']
export const SHARED_SKILL_PATH = 'skills/use-foggle-analytics/SKILL.md'
export const BUNDLED_OPENCODE_SKILL_PATH = 'opencode/skills/use-foggle-analytics/SKILL.md'
export const OPENCODE_PLUGIN_LICENSE_PATH = 'opencode/LICENSE'
export const HELD_LEGAL_PAGE_PATTERN = /foggle\.turinglamarr\.xyz\/(?:privacy|terms|support)\b/

const PLUGIN_HOST_FILE_PATTERN = /\.(?:json|md|ts|js|toml)$/
const TURINGLAMARR_HOST_PATTERN =
  /(?<![A-Za-z0-9-])((?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*turinglamarr\.xyz)(?![A-Za-z0-9-])/gi

const MANIFEST_FILES = [
  '.cursor-plugin/plugin.json',
  '.claude-plugin/plugin.json',
  'plugin.json',
  'mcp.json',
  '.mcp.json',
  'server.json',
]

const REQUIRED_PLUGIN_FILES = [
  ...MANIFEST_FILES,
  SHARED_SKILL_PATH,
  BUNDLED_OPENCODE_SKILL_PATH,
  'LICENSE',
  OPENCODE_PLUGIN_LICENSE_PATH,
  'README.md',
  'opencode/README.md',
  'opencode/package.json',
  'opencode/server/index.ts',
  'opencode/gui/init.ts',
  'opencode/gui/connection.ts',
  'opencode/gui/plugin.toml',
  'assets/foggle-logo.svg',
  'assets/foggle-logo.png',
  'assets/foggle-composer-icon.png',
]

const LICENSE_FIELDS = [
  ['.cursor-plugin/plugin.json', 'license'],
  ['.claude-plugin/plugin.json', 'license'],
  ['plugin.json', 'license'],
]

const MINIMUM_README_WORDS = 40

function readPluginFile(pluginRoot, relativePath) {
  return readFileSync(join(pluginRoot, relativePath), 'utf8')
}

function parseManifest(pluginRoot, relativePath) {
  try {
    return { relativePath, manifest: JSON.parse(readPluginFile(pluginRoot, relativePath)), problem: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { relativePath, manifest: null, problem: `${relativePath}: invalid JSON (${message})` }
  }
}

function listPluginFiles(pluginRoot, directory = pluginRoot) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) return listPluginFiles(pluginRoot, fullPath)
    return [relative(pluginRoot, fullPath).split(sep).join('/')]
  })
}

function missingFileProblems(pluginRoot) {
  return REQUIRED_PLUGIN_FILES.filter((relativePath) => !existsSync(join(pluginRoot, relativePath))).map(
    (relativePath) => `${relativePath}: missing`,
  )
}

const SHARED_OAUTH_URLS = {
  authorizationUrl: 'https://mcp.foggle.turinglamarr.xyz/oauth/authorize',
  tokenUrl: 'https://mcp.foggle.turinglamarr.xyz/oauth/token',
  registrationUrl: 'https://mcp.foggle.turinglamarr.xyz/oauth/register',
}

const RELATIVE_PATH_FIELDS = [
  { manifestPath: '.cursor-plugin/plugin.json', fieldPath: ['logo'], expectedPath: 'assets/foggle-logo.svg', targetKind: 'file' },
  { manifestPath: '.cursor-plugin/plugin.json', fieldPath: ['skills'], expectedPath: 'skills/', targetKind: 'directory' },
  { manifestPath: '.cursor-plugin/plugin.json', fieldPath: ['mcpServers'], expectedPath: 'mcp.json', targetKind: 'file' },
  { manifestPath: '.claude-plugin/plugin.json', fieldPath: ['icon'], expectedPath: './assets/foggle-logo.png', targetKind: 'file' },
  { manifestPath: '.claude-plugin/plugin.json', fieldPath: ['skills'], expectedPath: './skills/', targetKind: 'directory' },
  { manifestPath: '.claude-plugin/plugin.json', fieldPath: ['mcpServers'], expectedPath: './.mcp.json', targetKind: 'file' },
  { manifestPath: 'plugin.json', fieldPath: ['extensions', 'com.openai', 'interface', 'logo'], expectedPath: './assets/foggle-logo.png', targetKind: 'file' },
  { manifestPath: 'plugin.json', fieldPath: ['extensions', 'com.openai', 'interface', 'composerIcon'], expectedPath: './assets/foggle-composer-icon.png', targetKind: 'file' },
]

const VERSIONED_MANIFESTS = [
  '.cursor-plugin/plugin.json',
  '.claude-plugin/plugin.json',
  'plugin.json',
  'server.json',
]

const SEMANTIC_VERSION_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function describeValue(value) {
  return value === undefined ? 'missing' : JSON.stringify(value)
}

function isStrictlyInside(parentDirectory, candidatePath) {
  const relativePath = relative(parentDirectory, candidatePath)
  return (
    relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith('..' + sep) &&
    !isAbsolute(relativePath)
  )
}

function pathTargetKind(stats) {
  if (stats.isFile()) return 'file'
  if (stats.isDirectory()) return 'directory'
  return 'other'
}

function targetProblems(pluginRoot, label, declaredPath, targetKind) {
  const isAbsolutePath = isAbsolute(declaredPath) || win32.isAbsolute(declaredPath)
  if (isAbsolutePath || declaredPath.includes('\0')) {
    return [label + ' must resolve strictly inside plugins/foggle/']
  }
  const resolvedPath = resolve(pluginRoot, declaredPath)
  if (!isStrictlyInside(pluginRoot, resolvedPath)) {
    return [label + ' must resolve strictly inside plugins/foggle/']
  }
  if (declaredPath.split(/[\\/]/).includes('..') || declaredPath.includes('\\')) {
    return [label + ' must not contain traversal segments']
  }
  if (!existsSync(resolvedPath)) return [label + ' does not exist']
  const realTarget = realpathSync(resolvedPath)
  if (!isStrictlyInside(realpathSync(pluginRoot), realTarget)) {
    return [label + ' must resolve strictly inside plugins/foggle/']
  }
  if (pathTargetKind(statSync(realTarget)) === targetKind) return []
  return [label + ' must be a ' + targetKind]
}

function relativePathProblems(pluginRoot, manifests) {
  return RELATIVE_PATH_FIELDS.flatMap(({ manifestPath, fieldPath, expectedPath, targetKind }) => {
    const declaredPath = fieldPath.reduce(
      (value, field) => (isRecord(value) ? value[field] : undefined),
      manifests[manifestPath],
    )
    const label = manifestPath + ': ' + fieldPath.join('.')
    const expectedProblem = [label + ' must be the relative path "' + expectedPath + '"']
    if (typeof declaredPath !== 'string') return expectedProblem
    return [
      ...(declaredPath === expectedPath ? [] : expectedProblem),
      ...targetProblems(resolve(pluginRoot), label, declaredPath, targetKind),
    ]
  })
}

function isSemanticVersion(version) {
  return typeof version === 'string' && SEMANTIC_VERSION_PATTERN.test(version)
}

function versionProblems(manifests) {
  const versions = VERSIONED_MANIFESTS.map((manifestPath) => ({
    manifestPath,
    version: manifests[manifestPath].version,
  }))
  const invalidProblems = versions
    .filter(({ version }) => !isSemanticVersion(version))
    .map(({ manifestPath, version }) => manifestPath + ': version ' + describeValue(version) + ' is not a valid semantic version')
  const validVersions = versions.filter(({ version }) => isSemanticVersion(version))
  if (validVersions.length < 2) return invalidProblems
  const reference = validVersions[0]
  const mismatchProblems = validVersions
    .filter(({ version }) => version !== reference.version)
    .map(({ manifestPath, version }) =>
      manifestPath + ': version ' + version + ' does not match ' + reference.manifestPath + ' version ' + reference.version,
    )
  return [...invalidProblems, ...mismatchProblems]
}

function serverEntryProblems(label, server, expectedType) {
  if (!isRecord(server)) return [label + ': invalid server entry']
  const typeProblem =
    server.type === expectedType
      ? []
      : [label + ': transport type ' + describeValue(server.type) + ' is not ' + expectedType]
  const urlValue = typeof server.url === 'string' ? server.url : describeValue(server.url)
  const urlProblem =
    server.url === PRODUCTION_MCP_SERVER_URL
      ? []
      : [label + ': server URL ' + urlValue + ' is not ' + PRODUCTION_MCP_SERVER_URL]
  const localLaunchProblem =
    'command' in server || 'args' in server ? [label + ': remote server must not declare a local command'] : []
  return [...typeProblem, ...urlProblem, ...localLaunchProblem]
}

function declaredServerProblems(manifestPath, manifest, expectedType) {
  const servers = manifest.mcpServers
  if (!isRecord(servers)) return [manifestPath + ': mcpServers must be an object declaring only foggle']
  const missing = Object.hasOwn(servers, 'foggle') ? [] : [manifestPath + ': declares no server URL for foggle']
  return [
    ...missing,
    ...Object.entries(servers).flatMap(([serverName, server]) => [
      ...(serverName === 'foggle' ? [] : [manifestPath + ': unexpected server ' + serverName]),
      ...serverEntryProblems(manifestPath + ': server ' + serverName, server, expectedType),
    ]),
  ]
}

function registryRemoteProblems(registryServer) {
  const remotes = registryServer.remotes
  if (!Array.isArray(remotes) || remotes.length === 0) return ['server.json: declares no server URL']
  return remotes.flatMap((remote, index) => [
    ...(index === 0 ? [] : ['server.json: unexpected remote server at index ' + index]),
    ...serverEntryProblems('server.json: remote ' + index, remote, 'streamable-http'),
  ])
}

function oauthProblems(sharedMcp) {
  const authentication = sharedMcp.mcpServers?.foggle?.extensions?.['com.openai']?.auth
  if (!isRecord(authentication)) return ['mcp.json: server foggle declares no OpenAI OAuth configuration']
  const typeProblem = authentication.type === 'oauth' ? [] : ['mcp.json: OpenAI authentication type is not oauth']
  const clientProblem =
    authentication.client?.mode === 'dcr' ? [] : ['mcp.json: OpenAI OAuth client mode is not dcr']
  const urlProblems = Object.entries(SHARED_OAUTH_URLS)
    .filter(([field, expectedUrl]) => authentication[field] !== expectedUrl)
    .map(
      ([field, expectedUrl]) =>
        'mcp.json: ' + field + ' ' + describeValue(authentication[field]) + ' is not ' + expectedUrl,
    )
  return [...typeProblem, ...clientProblem, ...urlProblems]
}

function normalizedHostname(hostname) {
  return hostname.toLowerCase().replace(/\.$/, '')
}

function pluginHostnamesInText(fileText) {
  return [...fileText.matchAll(TURINGLAMARR_HOST_PATTERN)].map((match) => normalizedHostname(match[1]))
}

function uniqueHostnames(hostnames) {
  return [...new Set(hostnames)]
}

function unexpectedPluginHostProblems(pluginRoot, pluginFiles) {
  return pluginFiles
    .filter((relativePath) => PLUGIN_HOST_FILE_PATTERN.test(relativePath))
    .flatMap((relativePath) => {
      const hostnames = uniqueHostnames(pluginHostnamesInText(readPluginFile(pluginRoot, relativePath)))
      return hostnames
        .filter((hostname) => !ALLOWED_PLUGIN_HOSTS.includes(hostname))
        .map((hostname) => `${relativePath}: hostname ${hostname} is not an allowed plugin host`)
    })
}

function heldLegalPageProblems(pluginRoot, pluginFiles) {
  return pluginFiles
    .filter((relativePath) => /\.(?:json|md)$/.test(relativePath))
    .filter((relativePath) => HELD_LEGAL_PAGE_PATTERN.test(readPluginFile(pluginRoot, relativePath)))
    .map((relativePath) => `${relativePath}: links a held /privacy/, /terms/, or /support/ page`)
}

function bundledSkillSyncProblems(pluginRoot, skillFiles) {
  if (!skillFiles.includes(SHARED_SKILL_PATH) || !skillFiles.includes(BUNDLED_OPENCODE_SKILL_PATH)) return []
  const sharedSkillText = readPluginFile(pluginRoot, SHARED_SKILL_PATH)
  const bundledSkillText = readPluginFile(pluginRoot, BUNDLED_OPENCODE_SKILL_PATH)
  if (sharedSkillText === bundledSkillText) return []
  return [`${BUNDLED_OPENCODE_SKILL_PATH}: bundled skill does not match ${SHARED_SKILL_PATH}`]
}

function skillProblems(pluginRoot, pluginFiles) {
  const skillFiles = pluginFiles.filter((relativePath) => relativePath.endsWith('SKILL.md'))
  const allowedSkillFiles = [SHARED_SKILL_PATH, BUNDLED_OPENCODE_SKILL_PATH]
  const missingSkillProblems = allowedSkillFiles
    .filter((relativePath) => !skillFiles.includes(relativePath))
    .map((relativePath) => `missing skill at ${relativePath}`)
  const unexpectedSkillProblems = skillFiles
    .filter((relativePath) => !allowedSkillFiles.includes(relativePath))
    .map((relativePath) => `unexpected skill file: ${relativePath}`)
  return [...missingSkillProblems, ...unexpectedSkillProblems, ...bundledSkillSyncProblems(pluginRoot, skillFiles)]
}

function openCodeLicenseProblems(pluginRoot, pluginLicense) {
  const openCodeLicense = readPluginFile(pluginRoot, OPENCODE_PLUGIN_LICENSE_PATH)
  if (openCodeLicense === pluginLicense) return []
  return [`${OPENCODE_PLUGIN_LICENSE_PATH}: must match plugins/foggle/LICENSE`]
}

function licenseProblems(pluginRoot) {
  const pluginLicense = readPluginFile(pluginRoot, 'LICENSE')
  const pluginLicenseIsMit =
    pluginLicense.startsWith('MIT License') && !pluginLicense.includes('NO CLAUDE')
  const pluginLicenseProblems = pluginLicenseIsMit ? [] : ['LICENSE: plugin license is not the MIT License']
  const fieldProblems = LICENSE_FIELDS.filter(([relativePath]) => {
    const manifest = JSON.parse(readPluginFile(pluginRoot, relativePath))
    return manifest.license !== 'MIT'
  }).map(([relativePath]) => `${relativePath}: license field is not MIT`)
  return [...pluginLicenseProblems, ...openCodeLicenseProblems(pluginRoot, pluginLicense), ...fieldProblems]
}

function readmeProblems(pluginRoot) {
  const wordCount = readPluginFile(pluginRoot, 'README.md').split(/\s+/).filter(Boolean).length
  if (wordCount >= MINIMUM_README_WORDS) return []
  return [`README.md: ${wordCount} words, Claude requires at least ${MINIMUM_README_WORDS}`]
}

function registryProblems(pluginRoot) {
  const registryServer = JSON.parse(readPluginFile(pluginRoot, 'server.json'))
  const nameProblem = registryServer.name === 'xyz.turinglamarr/foggle' ? [] : ['server.json: name is not xyz.turinglamarr/foggle']
  const packagesProblem = 'packages' in registryServer ? ['server.json: remote-only entry must not list packages'] : []
  const descriptionProblem =
    typeof registryServer.description === 'string' && registryServer.description.length <= 100
      ? []
      : ['server.json: description missing or over 100 characters']
  return [...nameProblem, ...packagesProblem, ...descriptionProblem]
}

export function checkPluginManifests(repoRoot) {
  const pluginRoot = join(repoRoot, PLUGIN_DIRECTORY)
  const missing = missingFileProblems(pluginRoot)
  if (missing.length > 0) return missing
  const parsedManifests = MANIFEST_FILES.map((relativePath) => parseManifest(pluginRoot, relativePath))
  const parseProblems = parsedManifests.map(({ problem }) => problem).filter((problem) => problem !== null)
  if (parseProblems.length > 0) return parseProblems
  const shapeProblems = parsedManifests
    .filter(({ manifest }) => !isRecord(manifest))
    .map(({ relativePath }) => relativePath + ': manifest must be a JSON object')
  if (shapeProblems.length > 0) return shapeProblems
  const manifests = Object.fromEntries(parsedManifests.map(({ relativePath, manifest }) => [relativePath, manifest]))
  const pluginFiles = listPluginFiles(pluginRoot)
  return [
    ...relativePathProblems(pluginRoot, manifests),
    ...versionProblems(manifests),
    ...declaredServerProblems('mcp.json', manifests['mcp.json'], 'streamable-http'),
    ...declaredServerProblems('.mcp.json', manifests['.mcp.json'], 'http'),
    ...registryRemoteProblems(manifests['server.json']),
    ...oauthProblems(manifests['mcp.json']),
    ...unexpectedPluginHostProblems(pluginRoot, pluginFiles),
    ...heldLegalPageProblems(pluginRoot, pluginFiles),
    ...skillProblems(pluginRoot, pluginFiles),
    ...licenseProblems(pluginRoot),
    ...readmeProblems(pluginRoot),
    ...registryProblems(pluginRoot),
  ]
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

function reportProblems(problems) {
  if (problems.length === 0) {
    console.log(`plugin manifests: ${PLUGIN_DIRECTORY} is consistent`)
    return
  }
  problems.forEach((problem) => console.error(`check-plugin-manifests: ${problem}`))
  process.exitCode = 1
}

if (isMain) {
  reportProblems(checkPluginManifests(resolve(fileURLToPath(import.meta.url), '..', '..')))
}
