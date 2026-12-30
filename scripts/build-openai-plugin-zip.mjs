import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

export const PLUGIN_DIRECTORY = 'plugins/foggle'
export const OPENAI_PLUGIN_ZIP_PATH = 'dist-plugins/foggle-openai-plugin.zip'
export const PRODUCTION_MCP_ORIGIN = 'https://mcp.foggle.turinglamarr.xyz'
export const MCP_BASE_URL_VARIABLE = 'FOGGLE_PLUGIN_MCP_BASE_URL'

const TEXT_FILE_PATTERN = /\.(?:json|md|svg)$/
const TEXT_FILE_NAMES = ['LICENSE']
const ALLOWED_PLUGIN_FILES = [
  '.claude-plugin/plugin.json',
  '.cursor-plugin/plugin.json',
  '.mcp.json',
  'LICENSE',
  'README.md',
  'assets/foggle-composer-icon.png',
  'assets/foggle-logo.png',
  'assets/foggle-logo.svg',
  'mcp.json',
  'plugin.json',
  'server.json',
  'skills/integrate-foggle-sdk/SKILL.md',
  'skills/use-foggle-analytics/SKILL.md',
]
const FIXED_DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
const FIXED_DOS_TIME = 0

function isTextFile(relativePath) {
  const fileName = relativePath.split('/').pop()
  return TEXT_FILE_PATTERN.test(relativePath) || TEXT_FILE_NAMES.includes(fileName)
}

function assertNotSymbolicLink(baseDirectory, relativePath) {
  const stats = lstatSync(join(baseDirectory, relativePath))
  if (stats.isSymbolicLink()) {
    throw new Error('refusing symlink in plugin folder: ' + relativePath)
  }
  return stats
}

function readAllowedPluginFile(repoRoot, relativePath) {
  const pluginRoot = join(repoRoot, PLUGIN_DIRECTORY)
  const segments = relativePath.split('/')
  const parentPaths = segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/'))
  assertNotSymbolicLink(repoRoot, 'plugins')
  assertNotSymbolicLink(repoRoot, PLUGIN_DIRECTORY)
  parentPaths.forEach((parentPath) => assertNotSymbolicLink(pluginRoot, parentPath))
  const stats = assertNotSymbolicLink(pluginRoot, relativePath)
  if (!stats.isFile()) {
    throw new Error('plugin entry is not a regular file: ' + relativePath)
  }
  return readFileSync(join(pluginRoot, relativePath))
}

const TURING_LAMARR_APEX_HOSTNAME = 'turinglamarr.xyz'
const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/
const MCP_BASE_URL_ORIGIN_ERROR =
  MCP_BASE_URL_VARIABLE +
  ' must be a pure https origin on turinglamarr.xyz or a subdomain of turinglamarr.xyz'

function parseMcpBaseUrl(baseUrl) {
  try {
    return new URL(baseUrl)
  } catch {
    throw new Error(MCP_BASE_URL_ORIGIN_ERROR)
  }
}

function hostnameHasValidDnsLabels(hostname) {
  if (hostname.includes('..') || hostname.startsWith('.') || hostname.endsWith('.')) return false
  return hostname.split('.').every((label) => DNS_LABEL_PATTERN.test(label))
}

function isAllowedTuringLamarrHostname(hostname) {
  const normalizedHostname = hostname.toLowerCase()
  if (!hostnameHasValidDnsLabels(normalizedHostname)) return false
  return (
    normalizedHostname === TURING_LAMARR_APEX_HOSTNAME ||
    normalizedHostname.endsWith('.' + TURING_LAMARR_APEX_HOSTNAME)
  )
}

export function validateMcpBaseUrl(baseUrl) {
  if (typeof baseUrl !== 'string') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must be a string')
  }
  if (CONTROL_CHARACTER_PATTERN.test(baseUrl)) {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must not contain control characters')
  }
  const parsedUrl = parseMcpBaseUrl(baseUrl)
  if (parsedUrl.protocol !== 'https:') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must use https:')
  }
  if (parsedUrl.username !== '' || parsedUrl.password !== '') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must not include userinfo')
  }
  if (parsedUrl.search !== '' || parsedUrl.hash !== '') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must not include a query string or fragment')
  }
  if (parsedUrl.port !== '') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must not include a port')
  }
  if (parsedUrl.pathname !== '/') {
    throw new Error(MCP_BASE_URL_VARIABLE + ' must be a pure origin with no path')
  }
  if (!isAllowedTuringLamarrHostname(parsedUrl.hostname)) {
    throw new Error(MCP_BASE_URL_ORIGIN_ERROR)
  }
  if (baseUrl !== parsedUrl.origin) {
    throw new Error(MCP_BASE_URL_ORIGIN_ERROR)
  }
  return parsedUrl.origin
}

function rewriteOrigin(contents, mcpBaseUrl) {
  if (mcpBaseUrl === null) return contents
  return contents.replaceAll(PRODUCTION_MCP_ORIGIN, mcpBaseUrl)
}

export function collectPluginZipEntries(repoRoot, mcpBaseUrl = null) {
  return ALLOWED_PLUGIN_FILES.map((relativePath) => {
    const rawContents = readAllowedPluginFile(repoRoot, relativePath)
    const contents = isTextFile(relativePath)
      ? Buffer.from(rewriteOrigin(rawContents.toString('utf8'), mcpBaseUrl), 'utf8')
      : rawContents
    return { relativePath, contents }
  })
}

function localFileHeader(entry) {
  const nameBytes = Buffer.from(entry.relativePath, 'utf8')
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(0x0800, 6)
  header.writeUInt16LE(8, 8)
  header.writeUInt16LE(FIXED_DOS_TIME, 10)
  header.writeUInt16LE(FIXED_DOS_DATE, 12)
  header.writeUInt32LE(entry.checksum, 14)
  header.writeUInt32LE(entry.compressed.length, 18)
  header.writeUInt32LE(entry.contents.length, 22)
  header.writeUInt16LE(nameBytes.length, 26)
  header.writeUInt16LE(0, 28)
  return Buffer.concat([header, nameBytes])
}

function centralDirectoryHeader(entry) {
  const nameBytes = Buffer.from(entry.relativePath, 'utf8')
  const header = Buffer.alloc(46)
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(20, 6)
  header.writeUInt16LE(0x0800, 8)
  header.writeUInt16LE(8, 10)
  header.writeUInt16LE(FIXED_DOS_TIME, 12)
  header.writeUInt16LE(FIXED_DOS_DATE, 14)
  header.writeUInt32LE(entry.checksum, 16)
  header.writeUInt32LE(entry.compressed.length, 20)
  header.writeUInt32LE(entry.contents.length, 24)
  header.writeUInt16LE(nameBytes.length, 28)
  header.writeUInt32LE(entry.localHeaderOffset, 42)
  return Buffer.concat([header, nameBytes])
}

function endOfCentralDirectory(entryCount, centralDirectorySize, centralDirectoryOffset) {
  const record = Buffer.alloc(22)
  record.writeUInt32LE(0x06054b50, 0)
  record.writeUInt16LE(entryCount, 8)
  record.writeUInt16LE(entryCount, 10)
  record.writeUInt32LE(centralDirectorySize, 12)
  record.writeUInt32LE(centralDirectoryOffset, 16)
  return record
}

function isUnsafeZipEntryName(entryName) {
  if (typeof entryName !== 'string') return true
  return entryName.includes('\\') || entryName.startsWith('/') || entryName.includes('..')
}

export function buildZipArchive(entries) {
  const unsafeEntries = entries.filter((entry) => isUnsafeZipEntryName(entry.relativePath))
  if (unsafeEntries.length > 0) {
    throw new Error(
      'unsafe ZIP entry names: ' + unsafeEntries.map((entry) => JSON.stringify(entry.relativePath)).join(', '),
    )
  }
  const compressedEntries = entries.map((entry) => ({
    ...entry,
    checksum: crc32(entry.contents),
    compressed: deflateRawSync(entry.contents, { level: 9 }),
  }))
  const localParts = compressedEntries.reduce(
    (parts, entry) => {
      const header = localFileHeader(entry)
      return {
        buffers: [...parts.buffers, header, entry.compressed],
        offset: parts.offset + header.length + entry.compressed.length,
        placed: [...parts.placed, { ...entry, localHeaderOffset: parts.offset }],
      }
    },
    { buffers: [], offset: 0, placed: [] },
  )
  const centralDirectory = Buffer.concat(localParts.placed.map((entry) => centralDirectoryHeader(entry)))
  return Buffer.concat([
    ...localParts.buffers,
    centralDirectory,
    endOfCentralDirectory(compressedEntries.length, centralDirectory.length, localParts.offset),
  ])
}

export function buildOpenAiPluginZip(options = {}) {
  const repoRoot = resolve(options.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
  const requestedBaseUrl = options.mcpBaseUrl ?? null
  const mcpBaseUrl = requestedBaseUrl === null ? null : validateMcpBaseUrl(requestedBaseUrl)
  const entries = collectPluginZipEntries(repoRoot, mcpBaseUrl)
  const zipPath = join(repoRoot, OPENAI_PLUGIN_ZIP_PATH)
  mkdirSync(dirname(zipPath), { recursive: true })
  writeFileSync(zipPath, buildZipArchive(entries))
  return { zipPath, entryPaths: entries.map(({ relativePath }) => relativePath) }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    const { zipPath, entryPaths } = buildOpenAiPluginZip({ mcpBaseUrl: process.env[MCP_BASE_URL_VARIABLE] ?? null })
    console.log(`OpenAI plugin ZIP written to ${zipPath} with ${entryPaths.length} files:`)
    entryPaths.forEach((entryPath) => console.log(`  ${entryPath}`))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`build-openai-plugin-zip: ${message}`)
    process.exitCode = 1
  }
}
