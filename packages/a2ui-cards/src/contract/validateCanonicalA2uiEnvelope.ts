import { BASIC_CATALOG_ID, isBasicComponentType } from '../catalog.js'
import type { A2uiAgentMessage } from '../types.js'
import { PAYLOAD_BOUNDS, rejectOversizedUnknown } from '../security/bounds.js'
import { findPollutionKey, isPollutionKey, ownKeys, pathHasPollution, readOwn } from '../security/prototype.js'
import { isSafeActionId, isSafeSurfaceId } from '../security/propertyGuard.js'
import { validateAgentToRenderer } from '../security/schema.js'
import { sanitizeHttpsUrl } from '../security/urls.js'
import { ALLOWED_FOGGLE_ORIGIN, CANONICAL_A2UI_VERSION } from './constants.js'

export type CanonicalA2uiValidationFailureCode =
  | 'invalid_envelope'
  | 'invalid_surface_id'
  | 'surface_id_mismatch'
  | 'payload_too_large'
  | 'too_many_messages'
  | 'too_many_components'
  | 'tree_too_deep'
  | 'string_too_long'
  | 'array_too_long'
  | 'object_too_wide'
  | 'prototype_pollution'
  | 'schema_invalid'
  | 'unknown_catalog'
  | 'unknown_component'
  | 'empty_components'
  | 'duplicate_component_id'
  | 'missing_root_component'
  | 'disallowed_call'
  | 'disallowed_action'
  | 'disallowed_expression'
  | 'disallowed_origin'

export interface CanonicalA2uiEnvelope {
  readonly surfaceId: string
  readonly messages: readonly A2uiAgentMessage[]
  readonly fallbackText?: string
}

export type CanonicalA2uiEnvelopeValidationResult =
  | { readonly ok: true; readonly envelope: CanonicalA2uiEnvelope }
  | { readonly ok: false; readonly code: CanonicalA2uiValidationFailureCode; readonly message: string }

type Failure = { readonly code: CanonicalA2uiValidationFailureCode; readonly message: string }

const ENVELOPE_KEYS = new Set(['surfaceId', 'messages', 'fallbackText'])
const URL_FIELD_NAMES = new Set(['url', 'src', 'href', 'posterUrl'])
const TEMPLATE_EXPRESSION_PATTERN = /\$\{[^}]*\}/

export function validateCanonicalA2uiEnvelope(untrusted: unknown): CanonicalA2uiEnvelopeValidationResult {
  const precheck = precheckEnvelope(untrusted)
  if (precheck !== null) return fail(precheck)
  const record = untrusted as Readonly<Record<string, unknown>>
  const surfaceId = readOwn(record, 'surfaceId') as string
  const messages = readOwn(record, 'messages') as readonly unknown[]
  const messageError = validateMessageList(messages, surfaceId)
  if (messageError !== null) return fail(messageError)
  const fallbackText = readOwn(record, 'fallbackText')
  const canonical: CanonicalA2uiEnvelope =
    typeof fallbackText === 'string'
      ? { surfaceId, messages: messages as readonly A2uiAgentMessage[], fallbackText }
      : { surfaceId, messages: messages as readonly A2uiAgentMessage[] }
  return { ok: true, envelope: deepCloneAndFreeze(canonical) }
}

function fail(failure: Failure): CanonicalA2uiEnvelopeValidationResult {
  return { ok: false, code: failure.code, message: failure.message }
}

function precheckEnvelope(untrusted: unknown): Failure | null {
  if (untrusted === null || typeof untrusted !== 'object' || Array.isArray(untrusted)) {
    return { code: 'invalid_envelope', message: 'Canonical A2UI envelope must be a plain object.' }
  }
  const pollution = findPollutionKey(untrusted)
  if (pollution !== null) {
    return { code: 'prototype_pollution', message: `Rejected polluted key "${pollution}".` }
  }
  const sizeViolation = rejectOversizedUnknown(untrusted)
  if (sizeViolation !== null) return { code: sizeViolation.code, message: sizeViolation.message }
  const unknownKey = ownKeys(untrusted).find((key) => !ENVELOPE_KEYS.has(key))
  if (unknownKey !== undefined) {
    return { code: 'invalid_envelope', message: `Unexpected envelope key "${unknownKey}".` }
  }
  return checkEnvelopeHeader(untrusted)
}

function checkEnvelopeHeader(record: object): Failure | null {
  const surfaceId = readOwn(record, 'surfaceId')
  if (!isSafeSurfaceId(surfaceId)) {
    return { code: 'invalid_surface_id', message: 'Canonical A2UI envelope requires a valid surfaceId.' }
  }
  const fallbackText = readOwn(record, 'fallbackText')
  if (fallbackText !== undefined && (typeof fallbackText !== 'string' || fallbackText.length > PAYLOAD_BOUNDS.maxStringLength)) {
    return { code: 'invalid_envelope', message: 'fallbackText must be a bounded string when provided.' }
  }
  const messages = readOwn(record, 'messages')
  if (!Array.isArray(messages) || messages.length === 0) {
    return { code: 'invalid_envelope', message: 'Canonical A2UI envelope requires a non-empty messages array.' }
  }
  if (messages.length > PAYLOAD_BOUNDS.maxMessages) {
    return { code: 'too_many_messages', message: 'Canonical A2UI envelope exceeds the message-count cap.' }
  }
  return null
}

function validateMessageList(messages: readonly unknown[], expectedSurfaceId: string): Failure | null {
  const totalComponents = messages.reduce<number>((sum, message) => sum + messageComponentCount(message), 0)
  if (totalComponents > PAYLOAD_BOUNDS.maxComponents) {
    return { code: 'too_many_components', message: 'Canonical A2UI envelope exceeds the component-count cap.' }
  }
  return messages.map((message) => validateSingleMessage(message, expectedSurfaceId)).find((hit) => hit !== null) ?? null
}

function messageComponentCount(message: unknown): number {
  if (message === null || typeof message !== 'object') return 0
  const created = readOwn(message, 'createSurface')
  if (created !== null && typeof created === 'object' && Array.isArray(readOwn(created, 'components'))) {
    return (readOwn(created, 'components') as readonly unknown[]).length
  }
  const updated = readOwn(message, 'updateComponents')
  if (updated !== null && typeof updated === 'object' && Array.isArray(readOwn(updated, 'components'))) {
    return (readOwn(updated, 'components') as readonly unknown[]).length
  }
  return 0
}

function validateSingleMessage(message: unknown, expectedSurfaceId: string): Failure | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) {
    return { code: 'invalid_envelope', message: 'Each canonical A2UI message must be an object.' }
  }
  if (readOwn(message, 'callFunction') !== undefined || readOwn(message, 'functionResponse') !== undefined) {
    return { code: 'disallowed_call', message: 'Renderer function calls are disallowed in canonical A2UI envelopes.' }
  }
  if (readOwn(message, 'version') !== CANONICAL_A2UI_VERSION) {
    return { code: 'schema_invalid', message: 'Canonical A2UI message version must be "1.0".' }
  }
  const structureError = validateMessageVariant(message, expectedSurfaceId)
  if (structureError !== null) return structureError
  const treeError = inspectCanonicalTree(message, 0)
  if (treeError !== null) return treeError
  const schemaResult = validateAgentToRenderer(message)
  if (!schemaResult.ok) return { code: 'schema_invalid', message: schemaResult.message }
  return null
}

function validateMessageVariant(message: object, expectedSurfaceId: string): Failure | null {
  const created = readOwn(message, 'createSurface')
  if (created !== undefined) return validateCreateSurface(created, expectedSurfaceId)
  const updated = readOwn(message, 'updateComponents')
  if (updated !== undefined) return validateUpdateComponents(updated, expectedSurfaceId)
  const dataUpdate = readOwn(message, 'updateDataModel')
  if (dataUpdate !== undefined) return validateUpdateDataModel(dataUpdate, expectedSurfaceId)
  const deleted = readOwn(message, 'deleteSurface')
  if (deleted !== undefined) return validateSurfaceIdMatch(deleted, expectedSurfaceId)
  return { code: 'disallowed_call', message: 'Unsupported canonical A2UI message variant.' }
}

function validateSurfaceIdMatch(payload: unknown, expectedSurfaceId: string): Failure | null {
  if (payload === null || typeof payload !== 'object') {
    return { code: 'invalid_envelope', message: 'Message payload must be an object.' }
  }
  const surfaceId = readOwn(payload, 'surfaceId')
  if (surfaceId !== expectedSurfaceId) {
    return { code: 'surface_id_mismatch', message: 'Message surfaceId must match the envelope surfaceId.' }
  }
  return null
}

function validateCreateSurface(payload: unknown, expectedSurfaceId: string): Failure | null {
  const matchError = validateSurfaceIdMatch(payload, expectedSurfaceId)
  if (matchError !== null) return matchError
  const record = payload as object
  if (readOwn(record, 'catalogId') !== BASIC_CATALOG_ID) {
    return { code: 'unknown_catalog', message: 'createSurface catalogId must match the basic A2UI v1.0 catalog.' }
  }
  const components = readOwn(record, 'components')
  if (components === undefined) return null
  return validateComponentsList(components, true)
}

function validateUpdateComponents(payload: unknown, expectedSurfaceId: string): Failure | null {
  const matchError = validateSurfaceIdMatch(payload, expectedSurfaceId)
  if (matchError !== null) return matchError
  return validateComponentsList(readOwn(payload as object, 'components'), false)
}

function validateUpdateDataModel(payload: unknown, expectedSurfaceId: string): Failure | null {
  const matchError = validateSurfaceIdMatch(payload, expectedSurfaceId)
  if (matchError !== null) return matchError
  const path = readOwn(payload as object, 'path')
  if (path === undefined) return null
  if (typeof path !== 'string') return { code: 'schema_invalid', message: 'Data model path must be a string.' }
  if (pathHasPollution(path)) {
    return { code: 'prototype_pollution', message: 'Rejected polluted data-model path.' }
  }
  return null
}

function validateComponentsList(raw: unknown, requireRoot: boolean): Failure | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { code: 'empty_components', message: 'components array must be non-empty when present.' }
  }
  const idCheck = checkDuplicateComponentIds(raw)
  if (idCheck !== null) return idCheck
  if (requireRoot && !hasRootEntry(raw)) {
    return { code: 'missing_root_component', message: 'createSurface components must include a "root" component.' }
  }
  return raw.map(validateSingleComponent).find((hit) => hit !== null) ?? null
}

function checkDuplicateComponentIds(components: readonly unknown[]): Failure | null {
  const result = components.reduce<{ readonly seen: ReadonlySet<string>; readonly duplicate: string | null }>(
    (accumulator, entry) => {
      if (accumulator.duplicate !== null || entry === null || typeof entry !== 'object') return accumulator
      const id = readOwn(entry, 'id')
      if (typeof id !== 'string') return accumulator
      if (accumulator.seen.has(id)) return { seen: accumulator.seen, duplicate: id }
      return { seen: new Set([...accumulator.seen, id]), duplicate: null }
    },
    { seen: new Set<string>(), duplicate: null },
  )
  if (result.duplicate === null) return null
  return { code: 'duplicate_component_id', message: `Duplicate component id "${result.duplicate}".` }
}

function hasRootEntry(components: readonly unknown[]): boolean {
  return components.some((entry) => entry !== null && typeof entry === 'object' && readOwn(entry, 'id') === 'root')
}

function validateSingleComponent(entry: unknown): Failure | null {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    return { code: 'schema_invalid', message: 'Component entry must be an object.' }
  }
  const catalogId = readOwn(entry, '@catalogId')
  if (catalogId !== undefined && catalogId !== BASIC_CATALOG_ID) {
    return { code: 'unknown_catalog', message: 'Component @catalogId must match the basic A2UI v1.0 catalog.' }
  }
  const componentType = readOwn(entry, 'component')
  if (typeof componentType !== 'string' || !isBasicComponentType(componentType)) {
    return { code: 'unknown_component', message: `Unknown component type "${String(componentType)}".` }
  }
  if (componentType === 'Button') return validateButtonAction(readOwn(entry, 'action'))
  return null
}

function validateButtonAction(action: unknown): Failure | null {
  if (action === undefined || action === null || typeof action !== 'object') return null
  if (readOwn(action, 'functionCall') !== undefined) {
    return { code: 'disallowed_call', message: 'Button functionCall actions are disallowed in canonical envelopes.' }
  }
  const event = readOwn(action, 'event')
  if (event === undefined || event === null || typeof event !== 'object') return null
  const name = readOwn(event, 'name')
  if (!isSafeActionId(name)) {
    return { code: 'disallowed_action', message: `Action "${String(name)}" is not in the Foggle action allowlist.` }
  }
  return null
}

function inspectCanonicalTree(value: unknown, depth: number): Failure | null {
  if (depth > PAYLOAD_BOUNDS.maxTreeDepth) {
    return { code: 'tree_too_deep', message: 'Canonical A2UI payload exceeds the tree-depth cap.' }
  }
  if (typeof value === 'string') return inspectCanonicalString(value)
  if (Array.isArray(value)) return inspectCanonicalArray(value, depth)
  if (value === null || typeof value !== 'object') return null
  return inspectCanonicalObject(value, depth)
}

function inspectCanonicalString(value: string): Failure | null {
  if (value.length > PAYLOAD_BOUNDS.maxStringLength) {
    return { code: 'string_too_long', message: 'Canonical A2UI payload exceeds the string-length cap.' }
  }
  if (TEMPLATE_EXPRESSION_PATTERN.test(value)) {
    return { code: 'disallowed_expression', message: 'Template interpolation expressions are disallowed in canonical envelopes.' }
  }
  return null
}

function inspectCanonicalArray(values: readonly unknown[], depth: number): Failure | null {
  if (values.length > PAYLOAD_BOUNDS.maxArrayLength) {
    return { code: 'array_too_long', message: 'Canonical A2UI payload exceeds the array-length cap.' }
  }
  return values.map((entry) => inspectCanonicalTree(entry, depth + 1)).find((hit) => hit !== null) ?? null
}

function inspectCanonicalObject(value: object, depth: number): Failure | null {
  const keys = ownKeys(value)
  if (keys.length > PAYLOAD_BOUNDS.maxObjectKeys) {
    return { code: 'object_too_wide', message: 'Canonical A2UI payload exceeds the object-key cap.' }
  }
  const fieldHit = keys.map((key) => inspectCanonicalField(key, readOwn(value, key))).find((hit) => hit !== null)
  if (fieldHit !== undefined && fieldHit !== null) return fieldHit
  return keys.map((key) => inspectCanonicalTree(readOwn(value, key), depth + 1)).find((hit) => hit !== null) ?? null
}

function inspectCanonicalField(key: string, value: unknown): Failure | null {
  if (isPollutionKey(key)) {
    return { code: 'prototype_pollution', message: `Rejected polluted key "${key}".` }
  }
  if (key === '@call') {
    return { code: 'disallowed_call', message: 'Inline @call function invocations are disallowed in canonical envelopes.' }
  }
  if (key === '@catalogId' && value !== BASIC_CATALOG_ID) {
    return { code: 'unknown_catalog', message: 'Inline @catalogId must match the basic A2UI v1.0 catalog.' }
  }
  if ((key === '@path' || key === 'path') && typeof value === 'string' && pathHasPollution(value)) {
    return { code: 'prototype_pollution', message: 'Rejected polluted JSON Pointer path.' }
  }
  if (URL_FIELD_NAMES.has(key) && typeof value === 'string') {
    return inspectAllowedFoggleOrigin(value)
  }
  return null
}

function inspectAllowedFoggleOrigin(rawUrl: string): Failure | null {
  const safe = sanitizeHttpsUrl(rawUrl)
  if (!safe.ok) {
    return { code: 'disallowed_origin', message: `Rejected URL: ${safe.reason}.` }
  }
  const parsed = new URL(safe.href)
  if (parsed.origin !== ALLOWED_FOGGLE_ORIGIN) {
    return { code: 'disallowed_origin', message: `URL origin must be ${ALLOWED_FOGGLE_ORIGIN}.` }
  }
  return null
}

function deepCloneAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const cloned = value.map((entry) => deepCloneAndFreeze(entry))
    return Object.freeze(cloned) as unknown as T
  }
  const entries = ownKeys(value).map((key) => [key, deepCloneAndFreeze(readOwn(value, key))] as const)
  return Object.freeze(Object.fromEntries(entries)) as T
}
