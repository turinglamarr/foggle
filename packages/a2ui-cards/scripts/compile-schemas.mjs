import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Ajv2020 } from 'ajv/dist/2020.js'
import addFormatsImport from 'ajv-formats'
import standaloneCode from 'ajv/dist/standalone/index.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const schemaDir = join(root, 'src', 'schemas')
const outDir = join(root, 'src', 'security', 'compiled')
const addFormats = addFormatsImport

mkdirSync(outDir, { recursive: true })

const commonTypes = readJson('specification__v1_0__json__common_types.json')
const catalog = readJson('catalog.json')
const agentToRenderer = readJson('specification__v1_0__json__agent_to_renderer.json')
const rendererToAgent = readJson('specification__v1_0__json__renderer_to_agent.json')

const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  validateSchema: false,
  code: { source: true, esm: true },
})
addFormats(ajv)

ajv.addSchema(commonTypes)
ajv.addSchema({ ...commonTypes, $id: 'https://a2ui.org/specification/v1_0/catalogs/basic/common_types.json' })
ajv.addSchema(catalog)
ajv.addSchema({ ...catalog, $id: 'https://a2ui.org/specification/v1_0/catalog.json' })
ajv.addSchema(agentToRenderer)
ajv.addSchema(rendererToAgent)

writeValidator('agentToRenderer.js', 'https://a2ui.org/specification/v1_0/agent_to_renderer.json')
writeValidator('rendererToAgent.js', 'https://a2ui.org/specification/v1_0/renderer_to_agent.json')

function stripSchemaAnnotations(value) {
  if (Array.isArray(value)) return value.map(stripSchemaAnnotations)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => !((key === 'description' || key === 'instructions') && typeof entry === 'string'))
      .map(([key, entry]) => [key, stripSchemaAnnotations(entry)]),
  )
}

function readJson(name) {
  return stripSchemaAnnotations(JSON.parse(readFileSync(join(schemaDir, name), 'utf8')))
}

function writeValidator(fileName, schemaId) {
  const validate = ajv.getSchema(schemaId)
  if (validate === undefined) throw new Error(`Schema ${schemaId} failed to compile`)
  writeFileSync(join(outDir, fileName), standaloneCode(ajv, validate))
}
