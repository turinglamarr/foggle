import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it, onTestFinished } from 'vitest'
import { checkPluginManifests, PRODUCTION_MCP_SERVER_URL } from './check-plugin-manifests.mjs'
import { buildOpenAiPluginZip, buildZipArchive, validateMcpBaseUrl } from './build-openai-plugin-zip.mjs'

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
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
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

  it('reports an unexpected hostname committed in a manifest', () => {
    const root = temporaryRepoWithPlugin()
    const claudeMcpPath = join(root, 'plugins', 'foggle', '.mcp.json')
    writeFileSync(claudeMcpPath, readFileSync(claudeMcpPath, 'utf8').replaceAll('mcp.foggle', 'mcp.staging.foggle'))
    expect(checkPluginManifests(root).join('\n')).toContain(
      '.mcp.json: hostname mcp.staging.foggle.turinglamarr.xyz is not an allowed plugin host',
    )
  })

  it('reports an unexpected hostname committed in an OpenCode TypeScript file', () => {
    const root = temporaryRepoWithPlugin()
    const serverPluginPath = join(root, 'plugins', 'foggle', 'opencode', 'server', 'index.ts')
    writeFileSync(
      serverPluginPath,
      `${readFileSync(serverPluginPath, 'utf8')}\nconst leakedHost = 'mcp.staging.foggle.turinglamarr.xyz'\n`,
    )
    expect(checkPluginManifests(root).join('\n')).toContain(
      'opencode/server/index.ts: hostname mcp.staging.foggle.turinglamarr.xyz is not an allowed plugin host',
    )
  })

  it.each([
    ['staging.foggle.turinglamarr.xyz', 'bare staging hostname'],
    ['preview.turinglamarr.xyz', 'bare preview hostname'],
    ['https://mcp.staging.foggle.turinglamarr.xyz/mcp', 'multi-level staging URL'],
    ['HTTPS://STAGING.FOGGLE.TURINGLAMARR.XYZ/docs', 'uppercase staging URL'],
  ])('rejects the unexpected plugin host %s (%s)', (unexpectedHost) => {
    const root = temporaryRepoWithPlugin()
    const readmePath = join(root, 'plugins', 'foggle', 'README.md')
    writeFileSync(readmePath, `${readFileSync(readmePath, 'utf8')}\n${unexpectedHost}\n`)
    expect(checkPluginManifests(root).join('\n')).toContain('is not an allowed plugin host')
  })

  it('allows the production plugin hosts and the registry name xyz.turinglamarr/foggle', () => {
    expect(checkPluginManifests(repoRoot)).toEqual([])
    expect(readFileSync(join(pluginRoot, 'server.json'), 'utf8')).toContain('xyz.turinglamarr/foggle')
    expect(readFileSync(join(pluginRoot, 'mcp.json'), 'utf8')).toContain('mcp.foggle.turinglamarr.xyz')
    expect(readFileSync(join(pluginRoot, 'README.md'), 'utf8')).toContain('foggle.turinglamarr.xyz')
  })

  it('reports a held legal page link and a second skill copy', () => {
    const root = temporaryRepoWithPlugin()
    const readmePath = join(root, 'plugins', 'foggle', 'README.md')
    writeFileSync(readmePath, `${readFileSync(readmePath, 'utf8')}\nhttps://foggle.turinglamarr.xyz/privacy/\n`)
    mkdirSync(join(root, 'plugins', 'foggle', 'skills', 'another-skill'), { recursive: true })
    writeFileSync(join(root, 'plugins', 'foggle', 'skills', 'another-skill', 'SKILL.md'), '---\nname: another-skill\n---\n')
    const problems = checkPluginManifests(root).join('\n')
    expect(problems).toContain('held /privacy/')
    expect(problems).toContain('unexpected skill file')
  })

  it('reports invalid JSON and a missing manifest', () => {
    const root = temporaryRepoWithPlugin()
    writeFileSync(join(root, 'plugins', 'foggle', 'plugin.json'), '{ not json')
    expect(checkPluginManifests(root).join('\n')).toContain('plugin.json: invalid JSON')
    rmSync(join(root, 'plugins', 'foggle', 'server.json'))
    expect(checkPluginManifests(root)).toContain('server.json: missing')
  })
})

type JsonObject = { readonly [key: string]: unknown }

type MissingField = { readonly missing: true }
const REMOVE_FIELD: MissingField = { missing: true }

function withField(value: unknown, fieldPath: readonly (string | number)[], replacement: unknown): unknown {
  if (fieldPath.length === 0) return replacement
  const [field, ...remaining] = fieldPath
  const container = isJsonObject(value) || Array.isArray(value) ? value : {}
  const current = (container as Record<string, unknown>)[field]
  const updated = withField(current, remaining, replacement)
  if (Array.isArray(container)) {
    return Array.from({ length: Math.max(container.length, Number(field) + 1) }, (_, index) =>
      index === Number(field) ? updated : container[index],
    )
  }
  const entries = Object.entries(container).filter(([key]) => key !== String(field))
  if (updated === REMOVE_FIELD) return Object.fromEntries(entries)
  return Object.fromEntries([...entries, [String(field), updated]])
}

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

type ManifestChange = {
  readonly manifest: string
  readonly fieldPath: readonly (string | number)[]
  readonly value: unknown
}

type NegativeCheck = {
  readonly name: string
  readonly changes?: readonly ManifestChange[]
  readonly preparePlugin?: (copiedPlugin: string) => void
  readonly expectedProblem: string
}

const PRODUCTION_URL = 'https://mcp.foggle.turinglamarr.xyz/mcp'
const NON_DEVELOPMENT_URL = 'https://mcp.example.com/mcp'

const relativePathCases: readonly NegativeCheck[] = (
  [
    ['.cursor-plugin/plugin.json', ['logo'], 'assets/foggle-logo.svg'],
    ['.cursor-plugin/plugin.json', ['skills'], 'skills/'],
    ['.cursor-plugin/plugin.json', ['mcpServers'], 'mcp.json'],
    ['.claude-plugin/plugin.json', ['icon'], './assets/foggle-logo.png'],
    ['.claude-plugin/plugin.json', ['skills'], './skills/'],
    ['.claude-plugin/plugin.json', ['mcpServers'], './.mcp.json'],
    ['plugin.json', ['extensions', 'com.openai', 'interface', 'logo'], './assets/foggle-logo.png'],
    ['plugin.json', ['extensions', 'com.openai', 'interface', 'composerIcon'], './assets/foggle-composer-icon.png'],
  ] as const
).flatMap(([manifest, fieldPath, expectedPath]): NegativeCheck[] => {
  const label = manifest + ': ' + fieldPath.join('.')
  return [
    {
      name: label + ' escapes the plugin root',
      changes: [{ manifest, fieldPath, value: '../../outside' }],
      expectedProblem: label + ' must resolve strictly inside plugins/foggle/',
    },
    {
      name: label + ' is missing',
      changes: [{ manifest, fieldPath, value: REMOVE_FIELD }],
      expectedProblem: label + ' must be the relative path "' + expectedPath + '"',
    },
  ]
})

const versionCases: readonly NegativeCheck[] = [
  '.cursor-plugin/plugin.json',
  '.claude-plugin/plugin.json',
  'plugin.json',
  'server.json',
].flatMap((manifest): NegativeCheck[] => [
  {
    name: manifest + ' has a mismatched version',
    changes: [{ manifest, fieldPath: ['version'], value: '0.2.0' }],
    expectedProblem:
      manifest === '.cursor-plugin/plugin.json'
        ? '.claude-plugin/plugin.json: version 0.1.0 does not match .cursor-plugin/plugin.json version 0.2.0'
        : manifest + ': version 0.2.0 does not match .cursor-plugin/plugin.json version 0.1.0',
  },
  {
    name: manifest + ' has no version',
    changes: [{ manifest, fieldPath: ['version'], value: REMOVE_FIELD }],
    expectedProblem: manifest + ': version missing is not a valid semantic version',
  },
  ...['1.0', '01.0.0', 'v0.1.0', 1].map((invalidVersion) => ({
    name: manifest + ' has invalid semantic version ' + JSON.stringify(invalidVersion),
    changes: [{ manifest, fieldPath: ['version'], value: invalidVersion }],
    expectedProblem: manifest + ': version ' + JSON.stringify(invalidVersion) + ' is not a valid semantic version',
  })),
])

const oauthCases: readonly NegativeCheck[] = (
  [
    ['authorizationUrl', 'authorize'],
    ['tokenUrl', 'token'],
    ['registrationUrl', 'register'],
  ] as const
).flatMap(([field, endpoint]): NegativeCheck[] => [
  {
    name: field + ' points at another host',
    changes: [
      {
        manifest: 'mcp.json',
        fieldPath: ['mcpServers', 'foggle', 'extensions', 'com.openai', 'auth', field],
        value: 'https://mcp.example.com/oauth/' + endpoint,
      },
    ],
    expectedProblem:
      'mcp.json: ' + field + ' "https://mcp.example.com/oauth/' + endpoint + '" is not https://mcp.foggle.turinglamarr.xyz/oauth/' + endpoint,
  },
  {
    name: field + ' is missing',
    changes: [
      {
        manifest: 'mcp.json',
        fieldPath: ['mcpServers', 'foggle', 'extensions', 'com.openai', 'auth', field],
        value: REMOVE_FIELD,
      },
    ],
    expectedProblem: 'mcp.json: ' + field + ' missing is not https://mcp.foggle.turinglamarr.xyz/oauth/' + endpoint,
  },
])

const negativeChecks: readonly NegativeCheck[] = [
  ...[
    { manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle'], label: 'mcp.json: server foggle' },
    { manifest: '.mcp.json', fieldPath: ['mcpServers', 'foggle'], label: '.mcp.json: server foggle' },
    { manifest: 'server.json', fieldPath: ['remotes', 0], label: 'server.json: remote 0' },
  ].flatMap(({ manifest, fieldPath, label }): NegativeCheck[] => [
    {
      name: manifest + ' declares a local command',
      changes: [{ manifest, fieldPath: [...fieldPath, 'command'], value: 'node' }],
      expectedProblem: label + ': remote server must not declare a local command',
    },
    {
      name: manifest + ' declares local command arguments',
      changes: [{ manifest, fieldPath: [...fieldPath, 'args'], value: ['server.js'] }],
      expectedProblem: label + ': remote server must not declare a local command',
    },
    {
      name: manifest + ' declares both a local command and arguments',
      changes: [
        {
          manifest,
          fieldPath,
          value: {
            type: manifest === '.mcp.json' ? 'http' : 'streamable-http',
            url: PRODUCTION_URL,
            command: 'node',
            args: ['server.js'],
          },
        },
      ],
      expectedProblem: label + ': remote server must not declare a local command',
    },
  ]),
  ...['.cursor-plugin/plugin.json', '.claude-plugin/plugin.json', 'plugin.json'].map((manifest) => ({
    name: manifest + ' declares a different license',
    changes: [{ manifest, fieldPath: ['license'], value: 'Apache-2.0' }],
    expectedProblem: manifest + ': license field is not MIT',
  })),
  {
    name: 'plugin LICENSE is not MIT',
    preparePlugin: (copiedPlugin) => writeFileSync(join(copiedPlugin, 'LICENSE'), 'Apache License\n'),
    expectedProblem: 'LICENSE: plugin license is not the MIT License',
  },
  {
    name: 'shared MCP server uses a different production host',
    changes: [{ manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle', 'url'], value: NON_DEVELOPMENT_URL }],
    expectedProblem: 'mcp.json: server foggle: server URL ' + NON_DEVELOPMENT_URL + ' is not ' + PRODUCTION_URL,
  },
  {
    name: 'Claude MCP server uses a different production host',
    changes: [{ manifest: '.mcp.json', fieldPath: ['mcpServers', 'foggle', 'url'], value: NON_DEVELOPMENT_URL }],
    expectedProblem: '.mcp.json: server foggle: server URL ' + NON_DEVELOPMENT_URL + ' is not ' + PRODUCTION_URL,
  },
  {
    name: 'registry remote uses a different production host',
    changes: [{ manifest: 'server.json', fieldPath: ['remotes', 0, 'url'], value: NON_DEVELOPMENT_URL }],
    expectedProblem: 'server.json: remote 0: server URL ' + NON_DEVELOPMENT_URL + ' is not ' + PRODUCTION_URL,
  },
  {
    name: 'server URL is not a string',
    changes: [{ manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle', 'url'], value: 42 }],
    expectedProblem: 'mcp.json: server foggle: server URL 42 is not ' + PRODUCTION_URL,
  },
  ...relativePathCases,
  {
    name: 'Cursor logo points at a nonexistent file',
    changes: [{ manifest: '.cursor-plugin/plugin.json', fieldPath: ['logo'], value: 'assets/missing.svg' }],
    expectedProblem: '.cursor-plugin/plugin.json: logo does not exist',
  },
  {
    name: 'Claude skills path traverses and returns inside the plugin',
    changes: [{ manifest: '.claude-plugin/plugin.json', fieldPath: ['skills'], value: './assets/../skills/' }],
    expectedProblem: '.claude-plugin/plugin.json: skills must not contain traversal segments',
  },
  {
    name: 'OpenAI logo is an absolute path',
    changes: [
      {
        manifest: 'plugin.json',
        fieldPath: ['extensions', 'com.openai', 'interface', 'logo'],
        value: '/outside/foggle-logo.png',
      },
    ],
    expectedProblem: 'plugin.json: extensions.com.openai.interface.logo must resolve strictly inside plugins/foggle/',
  },
  {
    name: 'OpenAI composer icon is the plugin root',
    changes: [
      {
        manifest: 'plugin.json',
        fieldPath: ['extensions', 'com.openai', 'interface', 'composerIcon'],
        value: '.',
      },
    ],
    expectedProblem:
      'plugin.json: extensions.com.openai.interface.composerIcon must resolve strictly inside plugins/foggle/',
  },
  {
    name: 'Cursor skills points at a file',
    changes: [{ manifest: '.cursor-plugin/plugin.json', fieldPath: ['skills'], value: 'README.md' }],
    expectedProblem: '.cursor-plugin/plugin.json: skills must be a directory',
  },
  {
    name: 'Claude icon is replaced by a directory',
    preparePlugin: (copiedPlugin) => {
      rmSync(join(copiedPlugin, 'assets', 'foggle-logo.png'))
      mkdirSync(join(copiedPlugin, 'assets', 'foggle-logo.png'))
    },
    expectedProblem: '.claude-plugin/plugin.json: icon must be a file',
  },
  {
    name: 'Cursor logo is a symlink outside the plugin',
    preparePlugin: (copiedPlugin) => {
      const logo = join(copiedPlugin, 'assets', 'foggle-logo.svg')
      const outside = join(copiedPlugin, '..', 'outside.svg')
      writeFileSync(outside, '<svg />')
      rmSync(logo)
      symlinkSync(outside, logo)
    },
    expectedProblem: '.cursor-plugin/plugin.json: logo must resolve strictly inside plugins/foggle/',
  },
  ...versionCases,
  ...oauthCases,
  {
    name: 'OpenAI OAuth configuration is missing',
    changes: [{ manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle', 'extensions'], value: REMOVE_FIELD }],
    expectedProblem: 'mcp.json: server foggle declares no OpenAI OAuth configuration',
  },
  {
    name: 'shared MCP server has an invalid transport',
    changes: [{ manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle', 'type'], value: 'http' }],
    expectedProblem: 'mcp.json: server foggle: transport type "http" is not streamable-http',
  },
  {
    name: 'Claude MCP server has an invalid transport',
    changes: [{ manifest: '.mcp.json', fieldPath: ['mcpServers', 'foggle', 'type'], value: 'sse' }],
    expectedProblem: '.mcp.json: server foggle: transport type "sse" is not http',
  },
  {
    name: 'registry remote has an invalid transport',
    changes: [{ manifest: 'server.json', fieldPath: ['remotes', 0, 'type'], value: 'sse' }],
    expectedProblem: 'server.json: remote 0: transport type "sse" is not streamable-http',
  },
  ...['mcp.json', '.mcp.json'].map((manifest) => ({
    name: manifest + ' declares an unexpected extra server',
    changes: [
      {
        manifest,
        fieldPath: ['mcpServers', 'another-server'],
        value: { type: manifest === 'mcp.json' ? 'streamable-http' : 'http', url: PRODUCTION_URL },
      },
    ],
    expectedProblem: manifest + ': unexpected server another-server',
  })),
  {
    name: 'registry declares an unexpected extra remote',
    changes: [
      {
        manifest: 'server.json',
        fieldPath: ['remotes', 1],
        value: { type: 'streamable-http', url: PRODUCTION_URL },
      },
    ],
    expectedProblem: 'server.json: unexpected remote server at index 1',
  },
  {
    name: 'shared MCP server entry is null',
    changes: [{ manifest: 'mcp.json', fieldPath: ['mcpServers', 'foggle'], value: null }],
    expectedProblem: 'mcp.json: server foggle: invalid server entry',
  },
  {
    name: 'Claude MCP servers are an array',
    changes: [{ manifest: '.mcp.json', fieldPath: ['mcpServers'], value: [] }],
    expectedProblem: '.mcp.json: mcpServers must be an object declaring only foggle',
  },
]

describe('plugin manifest checker negative cases', () => {
  it.each(negativeChecks)('reports when $name', ({ changes, preparePlugin, expectedProblem }) => {
    const root = temporaryRepoWithPlugin()
    const copiedPlugin = join(root, 'plugins', 'foggle')
    ;(changes ?? []).forEach(({ manifest, fieldPath, value }) => {
      const manifestFile = join(copiedPlugin, manifest)
      const original: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'))
      writeFileSync(manifestFile, JSON.stringify(withField(original, fieldPath, value)))
    })
    preparePlugin?.(copiedPlugin)
    expect(checkPluginManifests(root)).toContain(expectedProblem)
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

  it('never includes stray secrets, lifecycle hooks, or app references in the archive', () => {
    const root = temporaryRepoWithPlugin()
    const copiedPlugin = join(root, 'plugins', 'foggle')
    const strayFiles = ['.env', 'hooks/hooks.json', '.app.json', 'assets/unused.png', 'skills/use-foggle-analytics/notes.md']
    strayFiles.forEach((relativePath) => {
      const strayFile = join(copiedPlugin, relativePath)
      mkdirSync(dirname(strayFile), { recursive: true })
      writeFileSync(strayFile, 'stray content')
    })
    const { zipPath, entryPaths } = buildOpenAiPluginZip({ repoRoot: root })
    const archivedPaths = [...readZipEntries(zipPath).keys()].toSorted()
    expect(entryPaths).toEqual(EXPECTED_PLUGIN_FILES)
    expect(archivedPaths).toEqual(EXPECTED_PLUGIN_FILES)
    strayFiles.forEach((relativePath) => expect(archivedPaths).not.toContain(relativePath))
  })

  it.each(['README.md', 'assets'])('refuses a symbolic link at the allowed plugin path %s', (relativePath) => {
    const root = temporaryRepoWithPlugin()
    const copiedPlugin = join(root, 'plugins', 'foggle')
    const allowedPath = join(copiedPlugin, relativePath)
    const outsidePath = join(root, 'outside')
    renameSync(allowedPath, outsidePath)
    symlinkSync(outsidePath, allowedPath)
    expect(() => buildOpenAiPluginZip({ repoRoot: root })).toThrow('refusing symlink in plugin folder: ' + relativePath)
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

  it.each([
    'https://mcp.example.com',
    'https://mcp.foggle.turinglamarr.xyz.example.com',
    '//mcp.foggle.turinglamarr.xyz',
    'mcp.foggle.turinglamarr.xyz',
    'https:mcp.foggle.turinglamarr.xyz',
    'https://mcp.foggle.turinglamarr.xyz:8443',
    '',
  ])('refuses to build a ZIP for the unapproved base URL "%s"', (baseUrl) => {
    const root = temporaryRepoWithPlugin()
    expect(() => buildOpenAiPluginZip({ repoRoot: root, mcpBaseUrl: baseUrl })).toThrow(
      'FOGGLE_PLUGIN_MCP_BASE_URL must be one of https://mcp.foggle.turinglamarr.xyz, https://mcp.dev.foggle.turinglamarr.xyz',
    )
    expect(existsSync(join(root, 'dist-plugins'))).toBe(false)
  })

  it.each(['https://mcp.foggle.turinglamarr.xyz', 'https://mcp.dev.foggle.turinglamarr.xyz'])(
    'accepts the approved base URL %s',
    (baseUrl) => {
      expect(validateMcpBaseUrl(baseUrl)).toBe(baseUrl)
    },
  )

  it.each([
    "assets\\foggle-logo.png",
    "/README.md",
    "..",
    "../outside.txt",
    "assets/../README.md",
    "assets/..hidden",
  ])('rejects the unsafe ZIP entry name %s', (relativePath) => {
    expect(() => buildZipArchive([{ relativePath, contents: Buffer.from('content') }])).toThrow(
      'unsafe ZIP entry names: ',
    )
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
