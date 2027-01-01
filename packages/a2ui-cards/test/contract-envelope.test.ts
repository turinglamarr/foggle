import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import {
  A2UI_JSON_MIME_TYPE,
  A2UI_MCP_EXTENSION_IDENTIFIER,
  ALLOWED_FOGGLE_ORIGIN,
  BASIC_CATALOG_ID,
  MCP_APPS_EXTENSION_IDENTIFIER,
  validateCanonicalA2uiEnvelope,
} from '../src/entries/contract.js'

const packageRoot = join(process.cwd(), 'packages/a2ui-cards')

async function importedModules(entryPoint: string): Promise<readonly string[]> {
  const result = await build({
    absWorkingDir: packageRoot,
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: 'esm',
    metafile: true,
    logLevel: 'silent',
  })
  return Object.keys(result.metafile.inputs)
}

function validEnvelope(overrides?: Partial<{ readonly surfaceId: string; readonly messages: readonly unknown[]; readonly fallbackText: string }>) {
  return {
    surfaceId: 'foggle_overview_acme',
    messages: [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'foggle_overview_acme',
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: 'root', component: 'Card', child: 'heading' },
            { id: 'heading', component: 'Text', text: 'Overview', variant: 'h1' },
          ],
        },
      },
    ],
    fallbackText: 'Overview summary',
    ...overrides,
  }
}

describe('./contract subpath and wire constants', () => {
  it('exports the canonical wire constants and stays completely DOM-free', async () => {
    expect(A2UI_MCP_EXTENSION_IDENTIFIER).toBe('org.a2ui/ui')
    expect(MCP_APPS_EXTENSION_IDENTIFIER).toBe('io.modelcontextprotocol/ui')
    expect(A2UI_JSON_MIME_TYPE).toBe('application/a2ui+json')
    expect(ALLOWED_FOGGLE_ORIGIN).toBe('https://foggle.turinglamarr.xyz')

    const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as {
      exports: Record<string, { import: string }>
    }
    expect(manifest.exports['./contract']?.import).toBe('./dist/entries/contract.js')

    const modules = await importedModules('src/entries/contract.ts')
    expect(modules.filter((modulePath) => /node_modules\/lit|src\/elements\/|src\/dynamicSurface\//.test(modulePath))).toEqual([])
  })
})

describe('validateCanonicalA2uiEnvelope', () => {
  it('accepts a valid envelope with omitted createSurface components followed by updateComponents', () => {
    const result = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
            },
          },
          {
            version: '1.0',
            updateComponents: {
              surfaceId: 'foggle_overview_acme',
              components: [{ id: 'root', component: 'Text', text: 'Loaded', variant: 'h1' }],
            },
          },
        ],
      }),
    )
    expect(result.ok).toBe(true)
  })

  it('returns deeply frozen detached output', () => {
    const source = validEnvelope()
    const result = validateCanonicalA2uiEnvelope(source)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.isFrozen(result.envelope)).toBe(true)
    expect(Object.isFrozen(result.envelope.messages)).toBe(true)
    expect(Object.isFrozen(result.envelope.messages[0])).toBe(true)
    expect(result.envelope).not.toBe(source)
    expect(result.envelope.messages).not.toBe(source.messages)
  })

  it('rejects empty components arrays on createSurface and updateComponents', () => {
    const onCreate = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [],
            },
          },
        ],
      }),
    )
    expect(onCreate.ok).toBe(false)
    if (!onCreate.ok) expect(onCreate.code).toBe('empty_components')

    const onUpdate = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            updateComponents: {
              surfaceId: 'foggle_overview_acme',
              components: [],
            },
          },
        ],
      }),
    )
    expect(onUpdate.ok).toBe(false)
    if (!onUpdate.ok) expect(onUpdate.code).toBe('empty_components')
  })

  it('rejects unknown component types, unknown catalogId, and foreign @catalogId', () => {
    const unknownComponent = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [{ id: 'root', component: 'ScriptTag', text: 'nope' }],
            },
          },
        ],
      }),
    )
    expect(unknownComponent.ok).toBe(false)
    if (!unknownComponent.ok) expect(['unknown_component', 'schema_invalid']).toContain(unknownComponent.code)

    const foreignCatalog = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: 'https://evil.example/catalog.json',
              components: [{ id: 'root', component: 'Text', text: 'Hi' }],
            },
          },
        ],
      }),
    )
    expect(foreignCatalog.ok).toBe(false)
    if (!foreignCatalog.ok) expect(foreignCatalog.code).toBe('unknown_catalog')

    const componentCatalog = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [
                {
                  id: 'root',
                  component: 'Text',
                  text: 'Hi',
                  '@catalogId': 'https://evil.example/catalog.json',
                },
              ],
            },
          },
        ],
      }),
    )
    expect(componentCatalog.ok).toBe(false)
    if (!componentCatalog.ok) expect(['unknown_catalog', 'schema_invalid']).toContain(componentCatalog.code)
  })

  it('rejects @call, renderer function calls, disallowed Button actions, and template expressions', () => {
    const withCall = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [
                { id: 'root', component: 'Text', text: { '@call': 'openUrl', args: { url: 'https://foggle.turinglamarr.xyz' } } },
              ],
            },
          },
        ],
      }),
    )
    expect(withCall.ok).toBe(false)
    if (!withCall.ok) expect(['disallowed_call', 'schema_invalid']).toContain(withCall.code)

    const withCallFunctionMsg = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            callFunction: { callId: '1', functionCall: { '@call': 'openUrl', args: {} } },
          },
        ],
      }),
    )
    expect(withCallFunctionMsg.ok).toBe(false)
    if (!withCallFunctionMsg.ok) expect(withCallFunctionMsg.code).toBe('disallowed_call')

    const badAction = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [
                { id: 'root', component: 'Button', child: 'label', action: { event: { name: 'delete_all_projects' } } },
                { id: 'label', component: 'Text', text: 'Delete' },
              ],
            },
          },
        ],
      }),
    )
    expect(badAction.ok).toBe(false)
    if (!badAction.ok) expect(badAction.code).toBe('disallowed_action')

    const withExpression = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [{ id: 'root', component: 'Text', text: 'Hello ${/secret/writeKey}' }],
            },
          },
        ],
      }),
    )
    expect(withExpression.ok).toBe(false)
    if (!withExpression.ok) expect(withExpression.code).toBe('disallowed_expression')
  })

  it('rejects prototype pollution keys and polluted JSON Pointer paths', () => {
    const pollutedKey = JSON.parse(
      '{"surfaceId":"foggle_overview_acme","messages":[{"version":"1.0","createSurface":{"surfaceId":"foggle_overview_acme","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"__proto__":{"polluted":true}}}}]}',
    )
    const keyResult = validateCanonicalA2uiEnvelope(pollutedKey)
    expect(keyResult.ok).toBe(false)
    if (!keyResult.ok) expect(keyResult.code).toBe('prototype_pollution')

    const pollutedPath = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [{ id: 'root', component: 'Text', text: { '@path': '/__proto__/x' } }],
            },
          },
        ],
      }),
    )
    expect(pollutedPath.ok).toBe(false)
    if (!pollutedPath.ok) expect(pollutedPath.code).toBe('prototype_pollution')
  })

  it('allows only https://foggle.turinglamarr.xyz URLs and rejects foreign origins', () => {
    const allowed = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [
                { id: 'root', component: 'Image', url: 'https://foggle.turinglamarr.xyz/assets/chart.png', description: 'Chart' },
              ],
            },
          },
        ],
      }),
    )
    expect(allowed.ok).toBe(true)

    const foreign = validateCanonicalA2uiEnvelope(
      validEnvelope({
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'foggle_overview_acme',
              catalogId: BASIC_CATALOG_ID,
              components: [
                { id: 'root', component: 'Image', url: 'https://evil.example/pixel.png', description: 'Evil' },
              ],
            },
          },
        ],
      }),
    )
    expect(foreign.ok).toBe(false)
    if (!foreign.ok) expect(foreign.code).toBe('disallowed_origin')
  })
})
