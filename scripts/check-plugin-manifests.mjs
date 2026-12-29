import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PLUGIN_DIRECTORY = 'plugins/foggle'
export const PRODUCTION_MCP_SERVER_URL = 'https://mcp.foggle.turinglamarr.xyz/mcp'
export const DEVELOPMENT_MCP_HOST_MARKER = 'mcp.dev.'
export const SHARED_SKILL_PATH = 'skills/use-foggle-analytics/SKILL.md'
export const HELD_LEGAL_PAGE_PATTERN = /foggle\.turinglamarr\.xyz\/(?:privacy|terms|support)\b/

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
  'LICENSE',
  'README.md',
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

function serverUrlsIn(manifest) {
  const declaredServers = Object.values(manifest?.mcpServers ?? {}).map((server) => server?.url)
  const registryRemotes = (manifest?.remotes ?? []).map((remote) => remote?.url)
  return [...declaredServers, ...registryRemotes].filter((url) => typeof url === 'string')
}

function serverUrlProblems(parsedManifests) {
  return parsedManifests.flatMap(({ relativePath, manifest }) =>
    serverUrlsIn(manifest)
      .filter((url) => url !== PRODUCTION_MCP_SERVER_URL)
      .map((url) => `${relativePath}: server URL ${url} is not ${PRODUCTION_MCP_SERVER_URL}`),
  )
}

function missingServerUrlProblems(parsedManifests) {
  const serverManifests = ['mcp.json', '.mcp.json', 'server.json']
  return parsedManifests
    .filter(({ relativePath }) => serverManifests.includes(relativePath))
    .filter(({ manifest }) => serverUrlsIn(manifest).length === 0)
    .map(({ relativePath }) => `${relativePath}: declares no server URL`)
}

function developmentHostProblems(pluginRoot, pluginFiles) {
  return pluginFiles
    .filter((relativePath) => /\.(?:json|md)$/.test(relativePath))
    .filter((relativePath) => readPluginFile(pluginRoot, relativePath).includes(DEVELOPMENT_MCP_HOST_MARKER))
    .map((relativePath) => `${relativePath}: contains the development host ${DEVELOPMENT_MCP_HOST_MARKER}`)
}

function heldLegalPageProblems(pluginRoot, pluginFiles) {
  return pluginFiles
    .filter((relativePath) => /\.(?:json|md)$/.test(relativePath))
    .filter((relativePath) => HELD_LEGAL_PAGE_PATTERN.test(readPluginFile(pluginRoot, relativePath)))
    .map((relativePath) => `${relativePath}: links a held /privacy/, /terms/, or /support/ page`)
}

function skillProblems(pluginRoot, pluginFiles) {
  const skillFiles = pluginFiles.filter((relativePath) => relativePath.endsWith('SKILL.md'))
  const onlySharedSkill = skillFiles.length === 1 && skillFiles[0] === SHARED_SKILL_PATH
  const duplicateProblem = onlySharedSkill
    ? []
    : [`expected exactly one skill at ${SHARED_SKILL_PATH}, found: ${skillFiles.join(', ') || 'none'}`]
  const skillPaths = ['.cursor-plugin/plugin.json', '.claude-plugin/plugin.json']
    .map((relativePath) => JSON.parse(readPluginFile(pluginRoot, relativePath)).skills)
    .filter((skillPath) => skillPath !== undefined)
  const badSkillPaths = skillPaths
    .filter((skillPath) => skillPath.replace(/^\.\//, '') !== 'skills/')
    .map((skillPath) => `skill path ${skillPath} does not point at skills/`)
  return [...duplicateProblem, ...badSkillPaths]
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
  return [...pluginLicenseProblems, ...fieldProblems]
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
  const pluginFiles = listPluginFiles(pluginRoot)
  return [
    ...serverUrlProblems(parsedManifests),
    ...missingServerUrlProblems(parsedManifests),
    ...developmentHostProblems(pluginRoot, pluginFiles),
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
