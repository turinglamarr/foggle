import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { checkPluginManifests, PRODUCTION_MCP_SERVER_URL } from './check-plugin-manifests.mjs'
import { buildOpenAiPluginZip, validateMcpBaseUrl } from './build-openai-plugin-zip.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const pluginRoot = join(repoRoot, 'plugins', 'foggle')
const TEMPORARY_ROOT_PREFIX = 'foggle-plugin-'

const EXPECTED_PLUGIN_FILES = [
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
  'skills/use-foggle-analytics/SKILL.md',
]

function temporaryRepoWithPlugin(): string {
  const root = mkdtempSync(join(tmpdir(), TEMPORARY_ROOT_PREFIX))
  cpSync(pluginRoot, join(root, 'plugins', 'foggle'), { recursive: true })
  return root
}

function readPluginJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(pluginRoot, relativePath), 'utf8'))
}

function readZipEntries(zipPath: string): Map<string, Buffer> {
  const archive = readFileSync(zipPath)
  const endOffset = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const entryCount = archive.readUInt16LE(endOffset + 10)
  const centralDirectoryOffset = archive.readUInt32LE(endOffset + 16)
  const entries = Array.from({ length: entryCount }).reduce<{ offset: number; found: [string, Buffer][] }>(
    (state) => {
      const nameLength = archive.readUInt16LE(state.offset + 28)
      const extraLength = archive.readUInt16LE(state.offset + 30)
      const commentLength = archive.readUInt16LE(state.offset + 32)
      const compressedSize = archive.readUInt32LE(state.offset + 20)
      const localHeaderOffset = archive.readUInt32LE(state.offset + 42)
      const name = archive.subarray(state.offset + 46, state.offset + 46 + nameLength).toString('utf8')
      const localNameLength = archive.readUInt16LE(localHeaderOffset + 26)
      const localExtraLength = archive.readUInt16LE(localHeaderOffset + 28)
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength
      const contents = inflateRawSync(archive.subarray(dataStart, dataStart + compressedSize))
      return {
        offset: state.offset + 46 + nameLength + extraLength + commentLength,
        found: [...state.found, [name, contents]],
      }
    },
    { offset: centralDirectoryOffset, found: [] },
  )
  return new Map(entries.found)
}

function packedFiles(packageDirectory: string): string[] {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: packageDirectory,
    encoding: 'utf8',
    env: { ...process.env, COREPACK_HOME: process.env.COREPACK_HOME, TMPDIR: process.env.TMPDIR },
  })
  const [packed] = JSON.parse(output) as { files: { path: string }[] }[]
  return packed.files.map((file) => file.path)
}

afterEach(() => {
  readdirSync(tmpdir())
    .filter((entryName) => entryName.startsWith(TEMPORARY_ROOT_PREFIX))
    .forEach((entryName) => rmSync(join(tmpdir(), entryName), { recursive: true, force: true }))
})

describe('plugin manifests', () => {
  it('passes every consistency check on the committed plugin', () => {
    expect(checkPluginManifests(repoRoot)).toEqual([])
  })

  it('points every server declaration at the production MCP URL', () => {
    const sharedMcp = readPluginJson('mcp.json') as { mcpServers: { foggle: { url: string; type: string } } }
    const claudeMcp = readPluginJson('.mcp.json') as { mcpServers: { foggle: { url: string; type: string } } }
    const registry = readPluginJson('server.json') as { name: string; remotes: { url: string }[]; packages?: unknown }
    expect(sharedMcp.mcpServers.foggle).toMatchObject({ type: 'streamable-http', url: PRODUCTION_MCP_SERVER_URL })
    expect(claudeMcp.mcpServers.foggle).toMatchObject({ type: 'http', url: PRODUCTION_MCP_SERVER_URL })
    expect(registry.name).toBe('xyz.turinglamarr/foggle')
    expect(registry.remotes).toEqual([{ type: 'streamable-http', url: PRODUCTION_MCP_SERVER_URL }])
    expect(registry.packages).toBeUndefined()
  })

  it('declares OpenAI OAuth with dynamic client registration on the shared MCP config', () => {
    const sharedMcp = readPluginJson('mcp.json') as {
      mcpServers: { foggle: { extensions: { 'com.openai': { auth: { type: string; registrationUrl: string; client: { mode: string } } } } } }
    }
    expect(sharedMcp.mcpServers.foggle.extensions['com.openai'].auth).toMatchObject({
      type: 'oauth',
      registrationUrl: 'https://mcp.foggle.turinglamarr.xyz/oauth/register',
      client: { mode: 'dcr' },
    })
  })

  it('names Turing Lamarr as publisher and keeps support reachable by email', () => {
    const cursorManifest = readPluginJson('.cursor-plugin/plugin.json') as { author: { name: string; email: string } }
    const claudeManifest = readPluginJson('.claude-plugin/plugin.json') as { author: { name: string; email: string } }
    expect(cursorManifest.author).toMatchObject({ name: 'Turing Lamarr', email: 'june@turinglamarr.com' })
    expect(claudeManifest.author).toMatchObject({ name: 'Turing Lamarr', email: 'june@turinglamarr.com' })
    expect(readFileSync(join(pluginRoot, 'README.md'), 'utf8')).toContain('june@turinglamarr.com')
  })

  it('ships no link to the held privacy, terms, or support pages', () => {
    const pluginText = EXPECTED_PLUGIN_FILES.filter((relativePath) => /\.(?:json|md)$/.test(relativePath))
      .map((relativePath) => readFileSync(join(pluginRoot, relativePath), 'utf8'))
      .join('\n')
    expect(pluginText).not.toMatch(/foggle\.turinglamarr\.xyz\/(?:privacy|terms|support)/)
    expect(existsSync(join(repoRoot, 'site', 'privacy'))).toBe(false)
    expect(existsSync(join(repoRoot, 'site', 'terms'))).toBe(false)
  })

  it('licenses the plugin folder under MIT and keeps the repository under MITNC-1.0', () => {
    const pluginLicense = readFileSync(join(pluginRoot, 'LICENSE'), 'utf8')
    const repositoryLicense = readFileSync(join(repoRoot, 'LICENSE'), 'utf8')
    expect(pluginLicense.startsWith('MIT License')).toBe(true)
    expect(pluginLicense).toContain('Copyright (c) 2026 Turing Lamarr')
    expect(pluginLicense).not.toContain('NO CLAUDE')
    expect(repositoryLicense).toContain('MITNC-1.0')
    expect(repositoryLicense).toContain('NO CLAUDE')
  })

  it('reuses the real brand assets byte for byte', () => {
    expect(readFileSync(join(pluginRoot, 'assets', 'foggle-logo.svg'))).toEqual(
      readFileSync(join(repoRoot, 'site', 'brand', 'foggle-icon-a.svg')),
    )
    expect(readFileSync(join(pluginRoot, 'assets', 'foggle-logo.png'))).toEqual(
      readFileSync(join(repoRoot, 'site', 'brand', 'foggle-icon-a.png')),
    )
    expect(readFileSync(join(pluginRoot, 'assets', 'foggle-composer-icon.png'))).toEqual(
      readFileSync(join(repoRoot, 'site', 'brand', 'foggle-icon-a.png')),
    )
  })

  it('reports a development host committed in a manifest', () => {
    const root = temporaryRepoWithPlugin()
    const claudeMcpPath = join(root, 'plugins', 'foggle', '.mcp.json')
    writeFileSync(claudeMcpPath, readFileSync(claudeMcpPath, 'utf8').replaceAll('mcp.foggle', 'mcp.dev.foggle'))
    expect(checkPluginManifests(root).join('\n')).toContain('mcp.dev.')
  })

  it('reports a held legal page link and a second skill copy', () => {
    const root = temporaryRepoWithPlugin()
    const readmePath = join(root, 'plugins', 'foggle', 'README.md')
    writeFileSync(readmePath, `${readFileSync(readmePath, 'utf8')}\nhttps://foggle.turinglamarr.xyz/privacy/\n`)
    mkdirSync(join(root, 'plugins', 'foggle', 'skills', 'another-skill'), { recursive: true })
    writeFileSync(join(root, 'plugins', 'foggle', 'skills', 'another-skill', 'SKILL.md'), '---\nname: another-skill\n---\n')
    const problems = checkPluginManifests(root).join('\n')
    expect(problems).toContain('held /privacy/')
    expect(problems).toContain('exactly one skill')
  })

  it('reports invalid JSON and a missing manifest', () => {
    const root = temporaryRepoWithPlugin()
    writeFileSync(join(root, 'plugins', 'foggle', 'plugin.json'), '{ not json')
    expect(checkPluginManifests(root).join('\n')).toContain('plugin.json: invalid JSON')
    rmSync(join(root, 'plugins', 'foggle', 'server.json'))
    expect(checkPluginManifests(root)).toContain('server.json: missing')
  })
})

describe('OpenAI plugin ZIP', () => {
  it('builds a valid archive with the plugin contents at the ZIP root', () => {
    const root = temporaryRepoWithPlugin()
    const { zipPath, entryPaths } = buildOpenAiPluginZip({ repoRoot: root })
    expect(entryPaths).toEqual(EXPECTED_PLUGIN_FILES)
    const entries = readZipEntries(zipPath)
    expect([...entries.keys()].toSorted()).toEqual(EXPECTED_PLUGIN_FILES)
    EXPECTED_PLUGIN_FILES.forEach((relativePath) => {
      expect(entries.get(relativePath)).toEqual(readFileSync(join(pluginRoot, relativePath)))
    })
    execFileSync('unzip', ['-t', zipPath])
  })

  it('leaves junk files and build output folders out of the archive', () => {
    const root = temporaryRepoWithPlugin()
    const copiedPlugin = join(root, 'plugins', 'foggle')
    writeFileSync(join(copiedPlugin, '.DS_Store'), 'junk')
    writeFileSync(join(copiedPlugin, 'assets', 'Thumbs.db'), 'junk')
    mkdirSync(join(copiedPlugin, 'dist-plugins'), { recursive: true })
    writeFileSync(join(copiedPlugin, 'dist-plugins', 'old.zip'), 'junk')
    const { entryPaths } = buildOpenAiPluginZip({ repoRoot: root })
    expect(entryPaths).toEqual(EXPECTED_PLUGIN_FILES)
  })

  it('refuses a plugin folder that carries an .app.json app reference', () => {
    const root = temporaryRepoWithPlugin()
    writeFileSync(join(root, 'plugins', 'foggle', '.app.json'), '{}')
    expect(() => buildOpenAiPluginZip({ repoRoot: root })).toThrow(/\.app\.json/)
  })

  it('rewrites only the ZIP copy to a development host and leaves committed files alone', () => {
    const root = temporaryRepoWithPlugin()
    const { zipPath } = buildOpenAiPluginZip({ repoRoot: root, mcpBaseUrl: 'https://mcp.dev.foggle.turinglamarr.xyz' })
    const entries = readZipEntries(zipPath)
    const zippedMcp = entries.get('mcp.json')?.toString('utf8') ?? ''
    expect(zippedMcp).toContain('https://mcp.dev.foggle.turinglamarr.xyz/mcp')
    expect(zippedMcp).toContain('https://mcp.dev.foggle.turinglamarr.xyz/oauth/token')
    expect(zippedMcp).not.toContain('https://mcp.foggle.turinglamarr.xyz')
    expect(entries.get('assets/foggle-logo.png')).toEqual(readFileSync(join(pluginRoot, 'assets', 'foggle-logo.png')))
    expect(readFileSync(join(root, 'plugins', 'foggle', 'mcp.json'), 'utf8')).toContain(PRODUCTION_MCP_SERVER_URL)
  })

  it('rejects unsafe development base URLs', () => {
    const unsafeBaseUrls = [
      'http://mcp.dev.foggle.turinglamarr.xyz',
      'javascript:alert(1)',
      'https://user:secret@mcp.dev.foggle.turinglamarr.xyz',
      'https://mcp.dev.foggle.turinglamarr.xyz/?x=1',
      'https://mcp.dev.foggle.turinglamarr.xyz/#fragment',
      'https://mcp.dev.foggle.turinglamarr.xyz/mcp',
      'https://mcp.dev.foggle.turinglamarr.xyz"; rm -rf /',
      `https://${'a'.repeat(260)}.example.com`,
    ]
    unsafeBaseUrls.forEach((baseUrl) => {
      expect(() => validateMcpBaseUrl(baseUrl)).toThrow(/FOGGLE_PLUGIN_MCP_BASE_URL/)
    })
    expect(validateMcpBaseUrl('https://mcp.dev.foggle.turinglamarr.xyz')).toBe('https://mcp.dev.foggle.turinglamarr.xyz')
  })
})

describe('npm tarballs', () => {
  const packages = [
    ['@foggle/core', join(repoRoot, 'packages', 'core')],
    ['@foggle/web', join(repoRoot, 'packages', 'web')],
    ['@foggle/a2ui-cards', join(repoRoot, 'packages', 'a2ui-cards')],
  ] as const

  packages.forEach(([packageName, packageDirectory]) => {
    it(`keeps plugins/ out of the ${packageName} tarball`, () => {
      execFileSync('pnpm', ['--filter', packageName, 'build'], { cwd: repoRoot, stdio: 'ignore' })
      const files = packedFiles(packageDirectory)
      expect(files.length).toBeGreaterThan(0)
      expect(files.filter((file) => file.startsWith('plugins/'))).toEqual([])
    })
  })
})
