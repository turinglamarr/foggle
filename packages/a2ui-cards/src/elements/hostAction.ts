import {
  ACTION_TO_MCP_TOOL_MAP,
  FIXED_ACTION_PROMPT_TEMPLATES,
  buildFixedModelContextUpdate,
  buildFixedModelMessage,
  chooseCardActionDelivery,
  hasTrustedUserGesture,
  toolNameForAction,
  validateApprovalActionAgainstPendingSet,
  type CardActionDeliveryDecision,
  type ChooseCardActionDeliveryInput,
  type FixedModelContextUpdate,
  type FoggleMcpToolName,
  type HostActionCapabilities,
  type HostCardAction,
  type UserActivationLike,
} from '../contract/actionBridge.js'
import { MAX_AI_PROMPT_BYTES, sanitizePrompt } from '../security/promptGuard.js'
import { isPollutionKey, ownKeys, readOwn } from '../security/prototype.js'
import {
  isSafeActionId,
  isSafePropertyKey,
  isSafeSurfaceId,
  sanitizeDescription,
} from '../security/propertyGuard.js'

export {
  ACTION_TO_MCP_TOOL_MAP,
  FIXED_ACTION_PROMPT_TEMPLATES,
  buildFixedModelContextUpdate,
  buildFixedModelMessage,
  chooseCardActionDelivery,
  hasTrustedUserGesture,
  toolNameForAction,
  validateApprovalActionAgainstPendingSet,
}
export type {
  CardActionDeliveryDecision,
  ChooseCardActionDeliveryInput,
  FixedModelContextUpdate,
  FoggleMcpToolName,
  HostActionCapabilities,
  HostCardAction,
  UserActivationLike,
}

export interface NormalizeHostCardActionOptions {
  readonly requireTrustedGesture?: boolean
  readonly userActivation?: UserActivationLike | null
}

type PayloadGuard = (payload: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>> | undefined

const RETRY_CARD_IDS = new Set(['highlights', 'conformance', 'path', 'entitlement', 'property_approval'])

const PAYLOAD_GUARDS: Readonly<Record<string, PayloadGuard>> = {
  send_prompt: guardSendPrompt,
  copy_ai_prompt: guardCopyAiPrompt,
  approve_property: guardApproveProperty,
  approve_all_properties: guardApproveAll,
  ignore_property: guardIgnoreProperty,
  undo_property_decision: guardUndoDecision,
  retry_pending_properties: guardRetryPending,
  refresh_highlights: guardCardRetry,
  retry_highlights: guardCardRetry,
  run_first_check: guardCardRetry,
  retry_conformance: guardCardRetry,
  retry_path: guardCardRetry,
  retry_entitlement: guardCardRetry,
  continue_free_view: guardCardRetry,
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (ownKeys(value).some((key) => isPollutionKey(key))) return undefined
  return value as Readonly<Record<string, unknown>>
}

function ownString(payload: Readonly<Record<string, unknown>>, key: string): string | undefined {
  if (!Object.hasOwn(payload, key)) return undefined
  const value = readOwn(payload, key)
  if (typeof value !== 'string') return undefined
  return value
}

function onlyOwnKeys(payload: Readonly<Record<string, unknown>>, allowed: readonly string[]): boolean {
  return ownKeys(payload).every((key) => allowed.includes(key))
}

function guardSendPrompt(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  const prompt = sanitizePrompt(readOwn(payload, 'prompt'))
  if (prompt === undefined) return undefined
  const propertyKey = ownString(payload, 'propertyKey')
  const card = ownString(payload, 'card')
  return {
    prompt,
    ...(isSafePropertyKey(propertyKey) ? { propertyKey } : {}),
    ...(card !== undefined && RETRY_CARD_IDS.has(card) ? { card } : {}),
  }
}

function guardCopyAiPrompt(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  const prompt = sanitizePrompt(readOwn(payload, 'prompt'), MAX_AI_PROMPT_BYTES)
  if (prompt === undefined) return undefined
  return { prompt }
}

function optionalDescription(
  payload: Readonly<Record<string, unknown>>,
): string | undefined | false {
  if (!Object.hasOwn(payload, 'description')) return undefined
  const description = sanitizeDescription(readOwn(payload, 'description'))
  if (description === undefined) return false
  return description
}

function approvalItem(value: unknown): { readonly key: string; readonly description?: string } | undefined {
  const record = asRecord(value)
  if (record === undefined) return undefined
  if (!onlyOwnKeys(record, ['key', 'description'])) return undefined
  const key = ownString(record, 'key')
  if (!isSafePropertyKey(key)) return undefined
  const description = optionalDescription(record)
  if (description === false) return undefined
  if (description === undefined || description.length === 0) return { key }
  return { key, description }
}

function guardApproveProperty(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['key', 'description'])) return undefined
  const item = approvalItem(payload)
  if (item === undefined) return undefined
  return item
}

function guardApproveAll(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['items'])) return undefined
  const raw = readOwn(payload, 'items')
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5) return undefined
  const items = raw.map((entry) => approvalItem(entry))
  if (items.some((entry) => entry === undefined)) return undefined
  return { items }
}

function guardIgnoreProperty(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['key'])) return undefined
  const key = ownString(payload, 'key')
  if (!isSafePropertyKey(key)) return undefined
  return { key }
}

function guardUndoDecision(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['key', 'previousDecision'])) return undefined
  const key = ownString(payload, 'key')
  const previousDecision = ownString(payload, 'previousDecision')
  if (!isSafePropertyKey(key)) return undefined
  if (previousDecision !== 'approved' && previousDecision !== 'ignored') return undefined
  return { key, previousDecision }
}

function guardRetryPending(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['card'])) return undefined
  if (ownString(payload, 'card') !== 'property_approval') return undefined
  return { card: 'property_approval' }
}

function guardCardRetry(
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!onlyOwnKeys(payload, ['card'])) return undefined
  if (!Object.hasOwn(payload, 'card')) return {}
  const card = ownString(payload, 'card')
  if (card === undefined || !RETRY_CARD_IDS.has(card)) return undefined
  return { card }
}

function payloadRecord(payload: unknown): Readonly<Record<string, unknown>> | undefined {
  if (payload === undefined) return {}
  return asRecord(payload)
}

export function guardHostPayload(
  actionId: string,
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> | undefined {
  if (!isSafeActionId(actionId)) return undefined
  if (!Object.hasOwn(PAYLOAD_GUARDS, actionId)) return undefined
  const guard = PAYLOAD_GUARDS[actionId]
  if (guard === undefined) return undefined
  return guard(payload)
}

function normalizeParts(
  surfaceId: unknown,
  actionId: unknown,
  payload: unknown,
  source: HostCardAction['source'],
): HostCardAction | undefined {
  if (!isSafeSurfaceId(surfaceId) || !isSafeActionId(actionId)) return undefined
  const record = payloadRecord(payload)
  if (record === undefined) return undefined
  const guarded = guardHostPayload(actionId, record)
  if (guarded === undefined) return undefined
  return { surfaceId, actionId, payload: guarded, source }
}

export function normalizeHostCardAction(
  event: Event,
  options?: NormalizeHostCardActionOptions,
): HostCardAction | undefined {
  if (!(event instanceof CustomEvent)) return undefined
  if (options?.requireTrustedGesture && !hasTrustedUserGesture(event, options.userActivation)) {
    return undefined
  }
  const detail = asRecord(event.detail)
  if (detail === undefined) return undefined
  if (event.type === 'foggle-action') {
    return normalizeParts(readOwn(detail, 'surfaceId'), readOwn(detail, 'actionId'), readOwn(detail, 'payload'), 'foggle-action')
  }
  if (event.type !== 'a2ui-action') return undefined
  const action = asRecord(readOwn(detail, 'action'))
  if (action === undefined) return undefined
  return normalizeParts(readOwn(action, 'surfaceId'), readOwn(action, 'name'), readOwn(action, 'context'), 'a2ui-action')
}
