import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DYNAMIC_BASIC_CATALOG_ID,
  dynamicSurfaceIdFor,
  type DynamicA2uiSurfaceEnvelope,
  type DynamicA2uiValidationFailureCode,
} from '../src/security/dynamicSurfaceValidator.js'

export interface SharedDynamicSurfaceVector {
  readonly name: string
  readonly input?: unknown
  readonly expectOk: boolean
  readonly failureCodes: readonly DynamicA2uiValidationFailureCode[]
}

const sharedFixture = JSON.parse(readFileSync(join(process.cwd(), 'fixtures', 'v2-shared-fixture.json'), 'utf8')) as {
  readonly dynamicA2uiSurface: { readonly vectors: readonly SharedDynamicSurfaceVector[] }
}

export const SHARED_VECTORS = sharedFixture.dynamicA2uiSurface.vectors

export const keepsCopyPrompt = (vector: SharedDynamicSurfaceVector) =>
  Object.hasOwn((vector.input ?? {}) as object, 'copyPromptText') && !vector.name.endsWith('is stripped')

export function sharedEnvelope(name: string): DynamicA2uiSurfaceEnvelope {
  const vector = SHARED_VECTORS.find((candidate) => candidate.name === name && candidate.expectOk)
  if (vector === undefined) throw new Error(`No passing vector named ${name}`)
  return structuredClone(vector.input) as DynamicA2uiSurfaceEnvelope
}

export function envelopeWith(components: readonly unknown[], extraFields: Readonly<Record<string, unknown>> = {}) {
  const surfaceId = dynamicSurfaceIdFor('cohort_comparison', 'proj_web_demo')
  return {
    envelopeVersion: '1.0',
    surfaceKind: 'dynamic',
    surfaceId,
    catalogVersion: 'a2ui-basic-1.0',
    catalogId: DYNAMIC_BASIC_CATALOG_ID,
    presentationLayout: 'cohort_comparison',
    messages: [{ version: '1.0', createSurface: { surfaceId, catalogId: DYNAMIC_BASIC_CATALOG_ID, components } }],
    fallbackMarkdown: 'Fallback **text**',
    ...extraFields,
  }
}

export const SINGLE_TEXT = [{ id: 'root', component: 'Text', text: 'Hello' }] as const
