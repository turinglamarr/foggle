import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkSource } from './check-rules.mjs'
import { checkPluginManifests } from './check-plugin-manifests.mjs'
import {
  displayedFoggleMcpServerUrl,
  foggleConnectionDialogLines,
  PRODUCTION_FOGGLE_MCP_SERVER_URL as GUI_PRODUCTION_FOGGLE_MCP_SERVER_URL,
} from '../plugins/foggle/opencode/gui/connection.ts'
import foggleOpenCodePlugin, {
  firstExistingSkillPath,
  foggleAnalyticsSkillCandidatePaths,
  foggleOverviewPromptText,
  loadFoggleAnalyticsSkill,
  PRODUCTION_FOGGLE_MCP_SERVER_URL,
  readFoggleAnalyticsSkill,
  resolveFoggleMcpServerUrl,
  type McpServerConfig,
  type OpenCodeServerContext,
} from '../plugins/foggle/opencode/server/index.ts'

const repoRoot = resolve(fileURLToPath(import.meta.url), '..', '..')
const pluginRoot = join(repoRoot, 'plugins', 'foggle')
const openCodePluginRoot = join(pluginRoot, 'opencode')
const sharedSkillPath = join(pluginRoot, 'skills', 'use-foggle-analytics', 'SKILL.md')
const bundledSkillPath = join(openCodePluginRoot, 'skills', 'use-foggle-analytics', 'SKILL.md')
const productionMcpServerUrl = 'https://mcp.foggle.turinglamarr.xyz/mcp'
const stagingMcpServerUrl = 'https://staging.example.com/mcp'
const exampleMcpServerUrl = 'https://mcp.example.com/mcp'
const developmentMcpHost = ['mcp', 'dev', 'foggle', 'turinglamarr', 'xyz'].join('.')

type RecordedCall = { readonly kind: string; readonly payload: unknown }

function recordingContext(
  pluginOptions: Readonly<Record<string, unknown>>,
  existingFoggleServer?: McpServerConfig,
) {
  const calls: RecordedCall[] = []
  const record = (kind: string) => (payload: unknown) => {
    calls.push({ kind, payload })
  }
  const configuredServers: Readonly<Record<string, McpServerConfig | undefined>> =
    existingFoggleServer === undefined ? {} : { foggle: existingFoggleServer }
  const context: OpenCodeServerContext = {
    options: pluginOptions,
    mcp: {
      transform: async (edit) =>
        edit({
          get: (name) => configuredServers[name],
          set: (name, config) => record('mcp.set')({ name, config }),
        }),
    },
    skill: {
      transform: async (edit) => edit({ add: record('skill.add') }),
    },
    command: {
      transform: async (edit) => edit({ add: record('command.add') }),
    },
    session: {
      prompt: async (input) => record('session.prompt')(input),
    },
  }
  return { context, calls }
}

function payloadsOfKind(calls: readonly RecordedCall[], kind: string): unknown[] {
  return calls.filter((call) => call.kind === kind).map((call) => call.payload)
}

async function loadPlugin(
  pluginOptions: Readonly<Record<string, unknown>> = {},
  existingFoggleServer?: McpServerConfig,
) {
  const { context, calls } = recordingContext(pluginOptions, existingFoggleServer)
  await foggleOpenCodePlugin.setup(context)
  return { context, calls }
}

function packedOpenCodePluginFiles(): string[] {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: openCodePluginRoot,
    encoding: 'utf8',
  })
  const [packed] = JSON.parse(output) as { files: { path: string }[] }[]
  return packed.files.map((file) => file.path)
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('OpenCode Foggle plugin server part', () => {
  it('identifies itself as the foggle plugin', () => {
    expect(foggleOpenCodePlugin.id).toBe('foggle')
  })

  it('wires the remote Foggle MCP server to the production URL by default', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', '')
    const { calls } = await loadPlugin()
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: productionMcpServerUrl } },
    ])
  })

  it('wires the MCP server to the FOGGLE_MCP_SERVER_URL environment override', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', stagingMcpServerUrl)
    const { calls } = await loadPlugin()
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: stagingMcpServerUrl } },
    ])
  })

  it('lets FOGGLE_MCP_SERVER_URL win over the foggleMcpServerUrl plugin option', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', stagingMcpServerUrl)
    const { calls } = await loadPlugin({ foggleMcpServerUrl: exampleMcpServerUrl })
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: stagingMcpServerUrl } },
    ])
  })

  it('wires the MCP server to the foggleMcpServerUrl plugin option when the environment override is unset', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', '')
    const { calls } = await loadPlugin({ foggleMcpServerUrl: stagingMcpServerUrl })
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: stagingMcpServerUrl } },
    ])
  })

  it('preserves an existing user mcp.servers.foggle entry', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', stagingMcpServerUrl)
    const { calls } = await loadPlugin(
      { foggleMcpServerUrl: exampleMcpServerUrl },
      { type: 'remote', url: 'https://user.example.com/mcp' },
    )
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([])
    expect(payloadsOfKind(calls, 'skill.add')).toHaveLength(1)
    expect(payloadsOfKind(calls, 'command.add')).toHaveLength(1)
  })

  it('preserves a disabled user mcp.servers.foggle entry', async () => {
    const { calls } = await loadPlugin({}, { type: 'remote', url: productionMcpServerUrl, disabled: true })
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([])
  })

  it('registers the bundled use-foggle-analytics skill', async () => {
    const { calls } = await loadPlugin()
    const bundledSkillText = readFileSync(bundledSkillPath, 'utf8')
    const registeredSkills = payloadsOfKind(calls, 'skill.add') as { path: string; content: string; description: string }[]
    expect(registeredSkills).toHaveLength(1)
    expect(registeredSkills[0].path).toBe(bundledSkillPath)
    expect(bundledSkillText.endsWith(registeredSkills[0].content)).toBe(true)
    expect(registeredSkills[0].content.startsWith('# Use Foggle analytics')).toBe(true)
    expect(registeredSkills[0].description).toContain('Answer product analytics questions with the Foggle MCP server.')
    expect(readFileSync(sharedSkillPath, 'utf8')).toBe(bundledSkillText)
  })

  it('registers the foggle-overview command, which asks the session through the skill', async () => {
    const { context, calls } = await loadPlugin()
    const commands = payloadsOfKind(calls, 'command.add') as {
      name: string
      execute: (invocation: unknown) => Promise<void>
    }[]
    expect(commands.map((command) => command.name)).toEqual(['foggle-overview'])
    await commands[0].execute({
      sessionID: 'session-1',
      prompt: { text: 'Which events do we track?', agent: 'build' },
      delivery: 'queue',
    })
    expect(payloadsOfKind(calls, 'session.prompt')).toEqual([
      {
        text: 'Use the use-foggle-analytics skill and the Foggle MCP tools to answer: Which events do we track?',
        agent: 'build',
        sessionID: 'session-1',
        delivery: 'queue',
      },
    ])
    expect(context.options).toEqual({})
  })
})

describe('Foggle MCP server URL resolution', () => {
  it('defaults to the production MCP server URL', () => {
    expect(resolveFoggleMcpServerUrl({ pluginOptions: {}, environmentVariables: {} })).toBe(
      PRODUCTION_FOGGLE_MCP_SERVER_URL,
    )
    expect(PRODUCTION_FOGGLE_MCP_SERVER_URL).toBe(productionMcpServerUrl)
  })

  it('lets FOGGLE_MCP_SERVER_URL beat foggleMcpServerUrl when both are set', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: exampleMcpServerUrl },
        environmentVariables: { FOGGLE_MCP_SERVER_URL: stagingMcpServerUrl },
      }),
    ).toBe(stagingMcpServerUrl)
  })

  it('uses the plugin option when the environment variable is unset', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: stagingMcpServerUrl },
        environmentVariables: {},
      }),
    ).toBe(stagingMcpServerUrl)
  })

  it('uses the environment variable when the plugin option is unset', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: {},
        environmentVariables: { FOGGLE_MCP_SERVER_URL: stagingMcpServerUrl },
      }),
    ).toBe(stagingMcpServerUrl)
  })

  it('treats blank overrides as unset', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: '  ' },
        environmentVariables: { FOGGLE_MCP_SERVER_URL: '' },
      }),
    ).toBe(PRODUCTION_FOGGLE_MCP_SERVER_URL)
  })

  it('falls through a blank environment override to the plugin option', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: `  ${stagingMcpServerUrl}  ` },
        environmentVariables: { FOGGLE_MCP_SERVER_URL: '   ' },
      }),
    ).toBe(stagingMcpServerUrl)
  })

  it.each(['http://mcp.example.com/mcp', 'mcp.example.com/mcp', 'https://'])(
    'refuses the non-https URL %s',
    (badUrl) => {
      expect(() =>
        resolveFoggleMcpServerUrl({ pluginOptions: { foggleMcpServerUrl: badUrl }, environmentVariables: {} }),
      ).toThrow('must be an https URL')
    },
  )

  it('refuses a non-https environment override', () => {
    expect(() =>
      resolveFoggleMcpServerUrl({
        pluginOptions: {},
        environmentVariables: { FOGGLE_MCP_SERVER_URL: 'http://staging.example.com/mcp' },
      }),
    ).toThrow('must be an https URL')
  })

  it('refuses a non-https environment override even when the plugin option is https', () => {
    expect(() =>
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: stagingMcpServerUrl },
        environmentVariables: { FOGGLE_MCP_SERVER_URL: 'http://mcp.example.com/mcp' },
      }),
    ).toThrow('must be an https URL')
  })
})

describe('shared skill parsing, fallback loading, and command prompt', () => {
  it('separates the frontmatter description from the skill body', () => {
    const skill = readFoggleAnalyticsSkill('/skills/example/SKILL.md', '---\nname: example\ndescription: Does a thing.\n---\n\n# Body\n')
    expect(skill).toEqual({
      id: 'use-foggle-analytics',
      name: 'use-foggle-analytics',
      description: 'Does a thing.',
      path: '/skills/example/SKILL.md',
      content: '# Body\n',
    })
  })

  it('loads the bundled skill before the shared plugin copy', () => {
    expect(foggleAnalyticsSkillCandidatePaths()).toEqual([bundledSkillPath, sharedSkillPath])
    expect(loadFoggleAnalyticsSkill().path).toBe(bundledSkillPath)
  })

  it('falls back to the shared skill path when the bundled copy is absent', () => {
    expect(firstExistingSkillPath([bundledSkillPath, sharedSkillPath], (candidatePath) => candidatePath === sharedSkillPath)).toBe(
      sharedSkillPath,
    )
  })

  it('asks how the app is doing when the command gets no question', () => {
    expect(foggleOverviewPromptText('   ')).toBe(
      'Use the use-foggle-analytics skill and the Foggle MCP tools to answer: How is my app doing?',
    )
  })
})

describe('OpenCode Desktop GUI connection dialog', () => {
  it('shows the production default when no plugin option is set', () => {
    expect(displayedFoggleMcpServerUrl({})).toBe(GUI_PRODUCTION_FOGGLE_MCP_SERVER_URL)
    expect(foggleConnectionDialogLines({})).toEqual([
      'MCP server: foggle',
      `Configured URL: ${productionMcpServerUrl}`,
      `This is the plugin option foggleMcpServerUrl when it is set, otherwise the production default ${productionMcpServerUrl}.`,
      'FOGGLE_MCP_SERVER_URL overrides both the plugin option and the default. An explicit mcp.servers.foggle entry still wins over every other source. Open /mcps to see the live server and whether foggle needs sign-in.',
    ])
  })

  it('shows the plugin option when foggleMcpServerUrl is set', () => {
    expect(displayedFoggleMcpServerUrl({ foggleMcpServerUrl: stagingMcpServerUrl })).toBe(stagingMcpServerUrl)
    expect(foggleConnectionDialogLines({ foggleMcpServerUrl: `  ${stagingMcpServerUrl}  ` })[1]).toBe(
      `Configured URL: ${stagingMcpServerUrl}`,
    )
  })

  it('treats a blank plugin option as the production default', () => {
    expect(displayedFoggleMcpServerUrl({ foggleMcpServerUrl: '  ' })).toBe(productionMcpServerUrl)
  })

  it('declares a GUI window command and dialog for the Foggle connection', () => {
    const guiManifest = readFileSync(join(openCodePluginRoot, 'gui', 'plugin.toml'), 'utf8')
    const guiEntry = readFileSync(join(openCodePluginRoot, 'gui', 'init.ts'), 'utf8')
    expect(guiManifest).toContain('id = "foggle"')
    expect(guiManifest).toContain('entry = "init.ts"')
    expect(guiEntry).toContain('plugin.defineWindow')
    expect(guiEntry).toContain('Foggle: Show connection')
    expect(guiEntry).toContain('foggle-connection')
    expect(guiEntry).toContain('ctx.AddCommand')
    expect(guiEntry).toContain('ctx.AddDialog')
    expect(guiEntry).toContain('foggleConnectionDialogLines')
  })
})

describe('OpenCode plugin package layout', () => {
  it('exports the server part and the GUI part where OpenCode looks for them', () => {
    const packageManifest = JSON.parse(readFileSync(join(openCodePluginRoot, 'package.json'), 'utf8'))
    expect(packageManifest.private).toBe(true)
    expect(packageManifest.exports).toEqual({
      '.': './server/index.ts',
      './gui-experimental': './gui/plugin.toml',
    })
    expect(packageManifest.license).toBe('MIT')
    expect(packageManifest.files).toEqual(['LICENSE', 'README.md', 'package.json', 'server', 'gui', 'skills'])
  })

  it('keeps the OpenCode plugin folder under the same MIT license as plugins/foggle', () => {
    const pluginLicense = readFileSync(join(pluginRoot, 'LICENSE'), 'utf8')
    const openCodeLicense = readFileSync(join(openCodePluginRoot, 'LICENSE'), 'utf8')
    const repositoryLicense = readFileSync(join(repoRoot, 'LICENSE'), 'utf8')
    expect(openCodeLicense).toBe(pluginLicense)
    expect(openCodeLicense.startsWith('MIT License')).toBe(true)
    expect(repositoryLicense).toContain('MITNC-1.0')
  })

  it('packs a self-contained tarball with the MIT license and analytics skill', () => {
    const packedFiles = packedOpenCodePluginFiles()
    expect(packedFiles).toEqual(
      expect.arrayContaining([
        'LICENSE',
        'README.md',
        'package.json',
        'server/index.ts',
        'gui/init.ts',
        'gui/connection.ts',
        'gui/plugin.toml',
        'skills/use-foggle-analytics/SKILL.md',
      ]),
    )
    expect(packedFiles.some((packedFile) => packedFile.includes('..'))).toBe(false)
  })

  it('keeps development MCP hosts out of the committed plugin folder', () => {
    expect(checkPluginManifests(repoRoot)).toEqual([])
    const committedPluginText = [
      'opencode/server/index.ts',
      'opencode/gui/init.ts',
      'opencode/gui/connection.ts',
      'opencode/gui/plugin.toml',
      'opencode/README.md',
      'opencode/package.json',
    ]
      .map((relativePath) => readFileSync(join(pluginRoot, relativePath), 'utf8'))
      .join('\n')
    expect(committedPluginText).not.toContain(developmentMcpHost)
  })

  it.each(['server/index.ts', 'gui/init.ts', 'gui/connection.ts'])(
    'keeps %s within the repo clean-code rules',
    (relativePath) => {
      const filePath = join(openCodePluginRoot, relativePath)
      expect(checkSource(relativePath, readFileSync(filePath, 'utf8'))).toEqual([])
    },
  )
})
