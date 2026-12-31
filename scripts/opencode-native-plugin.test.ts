import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkSource } from './check-rules.mjs'
import foggleOpenCodePlugin, {
  DEVELOPMENT_FOGGLE_MCP_SERVER_URL,
  foggleOverviewPromptText,
  readFoggleAnalyticsSkill,
  resolveFoggleMcpServerUrl,
  type OpenCodeServerContext,
} from '../plugins/foggle/opencode/server/index.ts'

const repoRoot = resolve(fileURLToPath(import.meta.url), '..', '..')
const openCodePluginRoot = join(repoRoot, 'plugins', 'foggle', 'opencode')
const sharedSkillPath = join(repoRoot, 'plugins', 'foggle', 'skills', 'use-foggle-analytics', 'SKILL.md')
const productionMcpServerUrl = 'https://mcp.foggle.turinglamarr.xyz/mcp'

type RecordedCall = { readonly kind: string; readonly payload: unknown }

function recordingContext(pluginOptions: Readonly<Record<string, unknown>>) {
  const calls: RecordedCall[] = []
  const record = (kind: string) => (payload: unknown) => {
    calls.push({ kind, payload })
  }
  const context: OpenCodeServerContext = {
    options: pluginOptions,
    mcp: {
      transform: async (edit) => edit({ set: (name, config) => record('mcp.set')({ name, config }) }),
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

async function loadPlugin(pluginOptions: Readonly<Record<string, unknown>> = {}) {
  const { context, calls } = recordingContext(pluginOptions)
  await foggleOpenCodePlugin.setup(context)
  return { context, calls }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('OpenCode Foggle plugin server part', () => {
  it('identifies itself as the foggle plugin', () => {
    expect(foggleOpenCodePlugin.id).toBe('foggle')
  })

  it('wires the remote Foggle MCP server to the dev URL by default', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', '')
    const { calls } = await loadPlugin()
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: 'https://mcp.dev.foggle.turinglamarr.xyz/mcp' } },
    ])
  })

  it('wires the MCP server to the FOGGLE_MCP_SERVER_URL environment override', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', productionMcpServerUrl)
    const { calls } = await loadPlugin()
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: productionMcpServerUrl } },
    ])
  })

  it('lets the foggleMcpServerUrl plugin option win over the environment override', async () => {
    vi.stubEnv('FOGGLE_MCP_SERVER_URL', 'https://mcp.example.com/mcp')
    const { calls } = await loadPlugin({ foggleMcpServerUrl: productionMcpServerUrl })
    expect(payloadsOfKind(calls, 'mcp.set')).toEqual([
      { name: 'foggle', config: { type: 'remote', url: productionMcpServerUrl } },
    ])
  })

  it('registers the shared use-foggle-analytics skill without copying it', async () => {
    const { calls } = await loadPlugin()
    const sharedSkillText = readFileSync(sharedSkillPath, 'utf8')
    const registeredSkills = payloadsOfKind(calls, 'skill.add') as { path: string; content: string; description: string }[]
    expect(registeredSkills).toHaveLength(1)
    expect(registeredSkills[0].path).toBe(sharedSkillPath)
    expect(sharedSkillText.endsWith(registeredSkills[0].content)).toBe(true)
    expect(registeredSkills[0].content.startsWith('# Use Foggle analytics')).toBe(true)
    expect(registeredSkills[0].description).toContain('Answer product analytics questions with the Foggle MCP server.')
  })

  it('tells the assistant to list projects when the project is unnamed or ambiguous', () => {
    const sharedSkillText = readFileSync(sharedSkillPath, 'utf8')
    expect(sharedSkillText).toContain('`foggle_list_projects`')
    expect(sharedSkillText).toContain('When the user does not name a `projectId`, or a tool reports that more than one project is available, call `foggle_list_projects` first.')
    expect(sharedSkillText).toContain('If one project or repo name is an obvious match, use that project.')
    expect(sharedSkillText).toContain("Otherwise list the user's projects by name and ask which one to inspect.")
  })

  it('requires a fresh overview tool call for each repeated foggle-overview command', async () => {
    const { calls } = await loadPlugin()
    const commands = payloadsOfKind(calls, 'command.add') as {
      execute: (invocation: unknown) => Promise<void>
    }[]
    const runOverview = (text: string) =>
      commands[0].execute({
        sessionID: 'session-1',
        prompt: { text },
        delivery: 'queue',
      })
    await runOverview('')
    await runOverview('How is my app doing?')
    await runOverview('Show the overview for my app')

    const prompts = payloadsOfKind(calls, 'session.prompt') as { text: string; sessionID: string }[]
    expect(prompts).toHaveLength(3)
    prompts.forEach((prompt, index) => {
      expect(prompt.sessionID).toBe('session-1')
      expect(prompt.text).toContain('Every time /foggle-overview runs, call the foggle_get_overview MCP tool again')
      expect(prompt.text).toContain('Never answer from earlier session text')
      expect(prompt.text).toContain('live cards only render when the tool is called')
      expect(prompt.text.endsWith(['How is my app doing?', 'How is my app doing?', 'Show the overview for my app'][index])).toBe(true)
    })
  })

  it('registers skill guidance to fetch fresh data and live cards for repeated analytics questions', async () => {
    const { calls } = await loadPlugin()
    const registeredSkills = payloadsOfKind(calls, 'skill.add') as { content: string }[]
    expect(registeredSkills).toHaveLength(1)
    expect(registeredSkills[0].content).toContain(
      'Whenever the user asks for an overview or repeats a command or query, make a fresh call to the appropriate Foggle MCP tool in that turn.',
    )
    expect(registeredSkills[0].content).toContain(
      'Do not answer from earlier session history. A fresh tool call returns live data and displays the MCP App cards.',
    )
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
        text: 'Use the use-foggle-analytics skill. Every time /foggle-overview runs, call the foggle_get_overview MCP tool again in this turn, even if you asked it before. Answer using that new result. Never answer from earlier session text, because the live cards only render when the tool is called. Question: Which events do we track?',
        agent: 'build',
        sessionID: 'session-1',
        delivery: 'queue',
      },
    ])
    expect(context.options).toEqual({})
  })
})

describe('Foggle MCP server URL resolution', () => {
  it('defaults to the dev MCP server URL', () => {
    expect(resolveFoggleMcpServerUrl({ pluginOptions: {}, environmentVariables: {} })).toBe(
      DEVELOPMENT_FOGGLE_MCP_SERVER_URL,
    )
  })

  it('treats blank overrides as unset', () => {
    expect(
      resolveFoggleMcpServerUrl({
        pluginOptions: { foggleMcpServerUrl: '  ' },
        environmentVariables: { FOGGLE_MCP_SERVER_URL: '' },
      }),
    ).toBe(DEVELOPMENT_FOGGLE_MCP_SERVER_URL)
  })

  it.each(['http://mcp.dev.foggle.turinglamarr.xyz/mcp', 'mcp.dev.foggle.turinglamarr.xyz', 'https://'])(
    'refuses the non-https URL %s',
    (badUrl) => {
      expect(() =>
        resolveFoggleMcpServerUrl({ pluginOptions: { foggleMcpServerUrl: badUrl }, environmentVariables: {} }),
      ).toThrow('must be an https URL')
    },
  )
})

describe('shared skill parsing and command prompt', () => {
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

  it('asks how the app is doing when the command gets no question', () => {
    expect(foggleOverviewPromptText('   ')).toBe(
      'Use the use-foggle-analytics skill. Every time /foggle-overview runs, call the foggle_get_overview MCP tool again in this turn, even if you asked it before. Answer using that new result. Never answer from earlier session text, because the live cards only render when the tool is called. Question: How is my app doing?',
    )
  })
})

describe('OpenCode plugin package layout', () => {
  it('exports the server part and the GUI part where OpenCode looks for them', () => {
    const packageManifest = JSON.parse(readFileSync(join(openCodePluginRoot, 'package.json'), 'utf8'))
    expect(packageManifest.exports).toEqual({
      '.': './server/index.ts',
      './gui-experimental': './gui/plugin.toml',
    })
    expect(packageManifest.license).toBe('MIT')
  })

  it('declares a GUI window command and dialog for the Foggle connection', () => {
    const guiManifest = readFileSync(join(openCodePluginRoot, 'gui', 'plugin.toml'), 'utf8')
    const guiEntry = readFileSync(join(openCodePluginRoot, 'gui', 'init.ts'), 'utf8')
    expect(guiManifest).toContain('id = "foggle"')
    expect(guiManifest).toContain('entry = "init.ts"')
    expect(guiEntry).toContain('plugin.defineWindow')
    expect(guiEntry).toContain('ctx.AddCommand')
    expect(guiEntry).toContain('ctx.AddDialog')
  })

  it('keeps Foggle connection dialog copy short and wrapped so lines fit the dialog', () => {
    const guiEntry = readFileSync(join(openCodePluginRoot, 'gui', 'init.ts'), 'utf8')
    const dialogTextLines = [...guiEntry.matchAll(/ui\.text\(\s*(?:`([^`]+)`|"([^"]+)")/g)].map(
      (match) => match[1] ?? match[2],
    )
    expect(guiEntry).toContain('w: "full"')
    expect(guiEntry).toContain('wrap: true')
    expect(guiEntry).not.toContain(
      'If FOGGLE_MCP_SERVER_URL is set and no plugin option is given, the server part uses that URL instead.',
    )
    expect(dialogTextLines).toEqual([
      'MCP server: foggle',
      'Server URL: ${serverUrl}',
      'Without a plugin option, FOGGLE_MCP_SERVER_URL is used when set.',
      'Open /mcps to see whether foggle is connected or needs sign-in.',
    ])
    expect(dialogTextLines.every((line) => line.length <= 64)).toBe(true)
  })

  it.each(['server/index.ts', 'gui/init.ts'])('keeps %s within the repo clean-code rules', (relativePath) => {
    const filePath = join(openCodePluginRoot, relativePath)
    expect(checkSource(relativePath, readFileSync(filePath, 'utf8'))).toEqual([])
  })
})
