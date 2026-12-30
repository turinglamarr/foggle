import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const PRODUCTION_FOGGLE_MCP_SERVER_URL = 'https://mcp.foggle.turinglamarr.xyz/mcp'
export const FOGGLE_MCP_SERVER_URL_OPTION = 'foggleMcpServerUrl'
export const FOGGLE_MCP_SERVER_URL_ENVIRONMENT_VARIABLE = 'FOGGLE_MCP_SERVER_URL'
export const FOGGLE_MCP_SERVER_NAME = 'foggle'
export const FOGGLE_ANALYTICS_SKILL_ID = 'use-foggle-analytics'
export const FOGGLE_OVERVIEW_COMMAND_NAME = 'foggle-overview'

const BUNDLED_SKILL_FILE_URL = new URL('../skills/use-foggle-analytics/SKILL.md', import.meta.url)
const SHARED_SKILL_FILE_URL = new URL('../../skills/use-foggle-analytics/SKILL.md', import.meta.url)
const FRONTMATTER_PATTERN = /^---\n([\s\S]*?)\n---\n*/

type EnvironmentVariables = Readonly<Record<string, string | undefined>>

export interface FoggleMcpServerUrlSources {
  readonly pluginOptions: Readonly<Record<string, unknown>>
  readonly environmentVariables: EnvironmentVariables
}

export interface FoggleAnalyticsSkill {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly path: string
  readonly content: string
}

export interface McpServerConfig {
  readonly type?: string
  readonly url?: string
  readonly disabled?: boolean
}

interface McpServerEditor {
  get(name: string): McpServerConfig | undefined
  set(name: string, config: { readonly type: 'remote'; readonly url: string }): void
}

interface SkillEditor {
  add(skill: FoggleAnalyticsSkill): void
}

interface CommandInvocation {
  readonly sessionID: string
  readonly prompt: Readonly<Record<string, unknown>> & { readonly text: string }
  readonly delivery: 'steer' | 'queue'
}

interface CommandEditor {
  add(definition: {
    readonly name: string
    readonly description: string
    readonly execute: (invocation: CommandInvocation) => Promise<void>
  }): void
}

export interface OpenCodeServerContext {
  readonly options: Readonly<Record<string, unknown>>
  readonly mcp: { transform(edit: (editor: McpServerEditor) => void): Promise<unknown> }
  readonly skill: { transform(edit: (editor: SkillEditor) => void): Promise<unknown> }
  readonly command: { transform(edit: (editor: CommandEditor) => void): Promise<unknown> }
  readonly session: {
    prompt(
      input: Readonly<Record<string, unknown>> & {
        readonly sessionID: string
        readonly text: string
        readonly delivery: 'steer' | 'queue'
      },
    ): Promise<unknown>
  }
}

function nonEmptyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function isHttpsUrl(candidate: string): boolean {
  try {
    return new URL(candidate).protocol === 'https:'
  } catch {
    return false
  }
}

export function resolveFoggleMcpServerUrl({
  pluginOptions,
  environmentVariables,
}: FoggleMcpServerUrlSources): string {
  const requestedUrl =
    nonEmptyText(pluginOptions[FOGGLE_MCP_SERVER_URL_OPTION]) ??
    nonEmptyText(environmentVariables[FOGGLE_MCP_SERVER_URL_ENVIRONMENT_VARIABLE]) ??
    PRODUCTION_FOGGLE_MCP_SERVER_URL
  if (isHttpsUrl(requestedUrl)) return requestedUrl
  throw new Error(
    `Foggle MCP server URL must be an https URL, received "${requestedUrl}". Set the plugin option "${FOGGLE_MCP_SERVER_URL_OPTION}" or ${FOGGLE_MCP_SERVER_URL_ENVIRONMENT_VARIABLE}.`,
  )
}

function frontmatterValue(frontmatter: string, fieldName: string): string {
  const prefix = `${fieldName}: `
  const matchingLine = frontmatter.split('\n').find((line) => line.startsWith(prefix))
  return matchingLine === undefined ? '' : matchingLine.slice(prefix.length).trim()
}

export function readFoggleAnalyticsSkill(skillFilePath: string, skillFileText: string): FoggleAnalyticsSkill {
  const frontmatter = FRONTMATTER_PATTERN.exec(skillFileText)?.[1] ?? ''
  return {
    id: FOGGLE_ANALYTICS_SKILL_ID,
    name: FOGGLE_ANALYTICS_SKILL_ID,
    description: frontmatterValue(frontmatter, 'description'),
    path: skillFilePath,
    content: skillFileText.replace(FRONTMATTER_PATTERN, ''),
  }
}

export function foggleAnalyticsSkillCandidatePaths(): readonly string[] {
  return [fileURLToPath(BUNDLED_SKILL_FILE_URL), fileURLToPath(SHARED_SKILL_FILE_URL)]
}

export function firstExistingSkillPath(
  candidatePaths: readonly string[],
  pathExists: (candidatePath: string) => boolean,
): string {
  const existingPath = candidatePaths.find((candidatePath) => pathExists(candidatePath))
  if (existingPath !== undefined) return existingPath
  throw new Error(
    'Foggle analytics skill file is missing from the OpenCode plugin package and the shared plugin folder.',
  )
}

export function loadFoggleAnalyticsSkill(): FoggleAnalyticsSkill {
  const skillFilePath = firstExistingSkillPath(foggleAnalyticsSkillCandidatePaths(), existsSync)
  return readFoggleAnalyticsSkill(skillFilePath, readFileSync(skillFilePath, 'utf8'))
}

export function foggleOverviewPromptText(questionFromUser: string): string {
  const question = nonEmptyText(questionFromUser) ?? 'How is my app doing?'
  return `Use the ${FOGGLE_ANALYTICS_SKILL_ID} skill and the Foggle MCP tools to answer: ${question}`
}

async function askFoggleOverview(context: OpenCodeServerContext, invocation: CommandInvocation): Promise<void> {
  await context.session.prompt({
    ...invocation.prompt,
    sessionID: invocation.sessionID,
    text: foggleOverviewPromptText(invocation.prompt.text),
    delivery: invocation.delivery,
  })
}

function registerFoggleMcpServer(editor: McpServerEditor, foggleMcpServerUrl: string): void {
  if (editor.get(FOGGLE_MCP_SERVER_NAME) !== undefined) return
  editor.set(FOGGLE_MCP_SERVER_NAME, { type: 'remote', url: foggleMcpServerUrl })
}

async function setupFogglePlugin(context: OpenCodeServerContext): Promise<void> {
  const foggleMcpServerUrl = resolveFoggleMcpServerUrl({
    pluginOptions: context.options,
    environmentVariables: process.env,
  })
  const foggleAnalyticsSkill = loadFoggleAnalyticsSkill()
  await context.mcp.transform((editor) => {
    registerFoggleMcpServer(editor, foggleMcpServerUrl)
  })
  await context.skill.transform((editor) => {
    editor.add(foggleAnalyticsSkill)
  })
  await context.command.transform((editor) => {
    editor.add({
      name: FOGGLE_OVERVIEW_COMMAND_NAME,
      description: 'Ask Foggle how your app is doing',
      execute: (invocation) => askFoggleOverview(context, invocation),
    })
  })
}

export default {
  id: 'foggle',
  setup: setupFogglePlugin,
}
