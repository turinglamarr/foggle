import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

export const PLUGIN_DIRECTORY = 'plugins/foggle'
export const OPENAI_PLUGIN_ZIP_PATH = 'dist-plugins/foggle-openai-plugin.zip'
export const PRODUCTION_MCP_ORIGIN = 'https://mcp.foggle.turinglamarr.xyz'
export const MCP_BASE_URL_VARIABLE = 'FOGGLE_PLUGIN_MCP_BASE_URL'

const TEXT_FILE_PATTERN = /\.(?:json|md|svg)$/
const TEXT_FILE_NAMES = ['LICENSE']
const JUNK_FILE_NAMES = new Set(['.DS_Store', 'Thumbs.db'])
const JUNK_DIRECTORY_NAMES = new Set(['dist-plugins', 'node_modules', '.git'])
const FORBIDDEN_ZIP_FILE_NAMES = new Set(['.app.json'])
const FIXED_DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
const FIXED_DOS_TIME = 0

function isTextFile(relativePath) {
  const fileName = relativePath.split('/').pop()
  return TEXT_FILE_PATTERN.test(relativePath) || TEXT_FILE_NAMES.includes(fileName)
}

function isJunk(entry) {
  if (JUNK_FILE_NAMES.has(entry.name)) return true
  return entry.isDirectory() && JUNK_DIRECTORY_NAMES.has(entry.name)
}

function listPluginEntries(pluginRoot, directory = pluginRoot) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => !isJunk(entry))
    .flatMap((entry) => {
      const fullPath = join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        throw new Error(`refusing symlink in plugin folder: ${relative(pluginRoot, fullPath)}`)
      }
      if (entry.isDirectory()) return listPluginEntries(pluginRoot, fullPath)
      return [relative(pluginRoot, fullPath).split(sep).join('/')]
    })
    .toSorted()
}

export function validateMcpBaseUrl(baseUrl) {
  const containsForbiddenCharacter =
    /[\s'"\\;|&$`()<>]/.test(baseUrl) || [...baseUrl].some((character) => character.charCodeAt(0) < 32)
  if (containsForbiddenCharacter) {
    throw new Error(`${MCP_BASE_URL_VARIABLE} contains whitespace, quotes, or shell characters`)
  }
  const parsed = new URL(baseUrl)
  const problems = [
    [parsed.protocol !== 'https:', 'must use https'],
    [parsed.username !== '' || parsed.password !== '', 'must not contain userinfo'],
    [parsed.search !== '' || parsed.hash !== '', 'must not contain a query or fragment'],
    [parsed.pathname !== '/' && parsed.pathname !== '', 'must be an origin without a path'],
    [baseUrl.length > 256, 'must be at most 256 characters'],
  ]
    .filter(([failed]) => failed)
    .map(([, reason]) => reason)
  if (problems.length > 0) {
    throw new Error(`${MCP_BASE_URL_VARIABLE} ${problems.join(', ')}`)
  }
  return parsed.origin
}

function rewriteOrigin(contents, mcpBaseUrl) {
  if (mcpBaseUrl === null) return contents
  return contents.replaceAll(PRODUCTION_MCP_ORIGIN, mcpBaseUrl)
}

export function collectPluginZipEntries(repoRoot, mcpBaseUrl = null) {
  const pluginRoot = join(repoRoot, PLUGIN_DIRECTORY)
  return listPluginEntries(pluginRoot).map((relativePath) => {
    const rawContents = readFileSync(join(pluginRoot, relativePath))
    const contents = isTextFile(relativePath)
      ? Buffer.from(rewriteOrigin(rawContents.toString('utf8'), mcpBaseUrl), 'utf8')
      : rawContents
    return { relativePath, contents }
  })
}

function forbiddenEntryProblems(entries) {
  return entries
    .filter(({ relativePath }) => FORBIDDEN_ZIP_FILE_NAMES.has(relativePath.split('/').pop()))
    .map(({ relativePath }) => `${relativePath}: .app.json app references cannot be submitted`)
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

export function buildZipArchive(entries) {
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
  const mcpBaseUrl = requestedBaseUrl === null || requestedBaseUrl === '' ? null : validateMcpBaseUrl(requestedBaseUrl)
  const entries = collectPluginZipEntries(repoRoot, mcpBaseUrl)
  const problems = forbiddenEntryProblems(entries)
  if (problems.length > 0) throw new Error(problems.join('; '))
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
