import { fillPromptTemplate, sanitizePrompt } from '../security/promptGuard.js'
import {
  buildSelectedCardContextSlice,
  buildSendToAgentMessage,
  SEND_TO_AGENT_ACTION_ID,
  type SelectedCardContextSlice,
} from '../sendToAgent/selectedCardContext.js'
import { isPollutionKey, ownKeys, readOwn } from '../security/prototype.js'
import { isSafeActionId, isSafePropertyKey, isSafeSurfaceId, sanitizeDescription } from '../security/propertyGuard.js'

export interface HostCardAction {
  readonly surfaceId: string
  readonly actionId: string
  readonly payload: Readonly<Record<string, unknown>>
  readonly source: 'foggle-action' | 'a2ui-action'
}

export interface HostActionCapabilities {
  readonly supportsToolsCall: boolean
  readonly supportsUiMessage: boolean
  readonly supportsUpdateModelContext: boolean
}

export interface FixedModelContextUpdate {
  readonly actionId: string
  readonly surfaceId: string
  readonly card?: string
  readonly propertyKey?: string
  readonly previousDecision?: 'approved' | 'ignored'
}

export type CardActionDeliveryDecision =
  | {
      readonly kind: 'tools_call'
      readonly toolName: FoggleMcpToolName
      readonly actionId: string
      readonly payload: Readonly<Record<string, unknown>>
    }
  | {
      readonly kind: 'ui_message'
      readonly text: string
      readonly fallbackCopyText: string
    }
  | {
      readonly kind: 'ui_update_model_context'
      readonly context: FixedModelContextUpdate
      readonly fallbackCopyText: string
    }
  | {
      readonly kind: 'local_only'
      readonly actionId: string
    }
  | {
      readonly kind: 'blocked'
      readonly reason: 'disallowed_action' | 'untrusted_gesture' | 'invalid_approval_payload' | 'invalid_prompt_payload'
    }
  | {
      readonly kind: 'send_to_agent'
      readonly messageMethod: 'ui/message'
      readonly message: string
      readonly modelContextMethod: 'ui/update-model-context'
      readonly modelContextUpdate: SelectedCardContextSlice | undefined
      readonly modelContextDelivery: 'best_effort'
    }
  | {
      readonly kind: 'unsupported'
      readonly reason: 'tools_call_unavailable' | 'ui_message_unavailable'
    }

export interface ChooseCardActionDeliveryInput {
  readonly action: HostCardAction
  readonly hostCapabilities: HostActionCapabilities
  readonly trustedGesture: boolean
  readonly renderedPendingKeys?: ReadonlySet<string>
}

export const ACTION_TO_MCP_TOOL_MAP = Object.freeze({
  approve_property: 'foggle_approve_properties',
  approve_all_properties: 'foggle_approve_properties',
  ignore_property: 'foggle_approve_properties',
  undo_property_decision: 'foggle_approve_properties',
  retry_pending_properties: 'foggle_list_pending_properties',
  refresh_highlights: 'foggle_get_highlights',
  retry_highlights: 'foggle_get_highlights',
  run_first_check: 'foggle_get_conformance',
  retry_conformance: 'foggle_get_conformance',
  retry_path: 'foggle_get_path',
  retry_entitlement: 'foggle_get_entitlement',
} as const)

export type FoggleMcpToolName = (typeof ACTION_TO_MCP_TOOL_MAP)[keyof typeof ACTION_TO_MCP_TOOL_MAP]

const MUTATION_ACTION_IDS: ReadonlySet<string> = new Set([
  'approve_property',
  'approve_all_properties',
  'ignore_property',
  'undo_property_decision',
])

const RETRY_CARD_IDS: ReadonlySet<string> = new Set([
  'highlights',
  'conformance',
  'path',
  'entitlement',
  'property_approval',
])

const MAX_APPROVAL_BATCH_ITEMS = 5

export const FIXED_ACTION_PROMPT_TEMPLATES = Object.freeze({
  send_prompt_default: 'Review the current Foggle analytics card and suggest the next fix.',
  send_prompt_card: 'Review the Foggle {card} card and suggest the next fix.',
  send_prompt_property: 'Inspect pending property {propertyKey} in Foggle and suggest whether to approve or ignore it.',
} as const)

export interface UserActivationLike {
  readonly isActive: boolean
}

export function hasTrustedUserGesture(
  event: { readonly isTrusted?: boolean },
  userActivation?: UserActivationLike | null,
): boolean {
  if (event.isTrusted !== true) return false
  if (userActivation !== undefined && userActivation !== null) {
    return userActivation.isActive === true
  }
  return true
}

export function toolNameForAction(actionId: string): FoggleMcpToolName | undefined {
  if (!Object.hasOwn(ACTION_TO_MCP_TOOL_MAP, actionId)) return undefined
  return ACTION_TO_MCP_TOOL_MAP[actionId as keyof typeof ACTION_TO_MCP_TOOL_MAP]
}

export function buildFixedModelMessage(action: HostCardAction): string | undefined {
  if (!isSafeActionId(action.actionId) || action.actionId !== 'send_prompt') return undefined
  const propertyKey = readOwn(action.payload, 'propertyKey')
  if (isSafePropertyKey(propertyKey)) {
    return fillPromptTemplate(FIXED_ACTION_PROMPT_TEMPLATES.send_prompt_property, { propertyKey })
  }
  const card = readOwn(action.payload, 'card')
  if (typeof card === 'string' && RETRY_CARD_IDS.has(card)) {
    return fillPromptTemplate(FIXED_ACTION_PROMPT_TEMPLATES.send_prompt_card, { card })
  }
  return FIXED_ACTION_PROMPT_TEMPLATES.send_prompt_default
}

export function buildFixedModelContextUpdate(action: HostCardAction): FixedModelContextUpdate | undefined {
  if (!isSafeActionId(action.actionId) || !isSafeSurfaceId(action.surfaceId)) return undefined
  const propertyKey = readOwn(action.payload, 'propertyKey')
  const card = readOwn(action.payload, 'card')
  const previousDecision = readOwn(action.payload, 'previousDecision')
  return Object.freeze({
    actionId: action.actionId,
    surfaceId: action.surfaceId,
    ...(typeof card === 'string' && RETRY_CARD_IDS.has(card) ? { card } : {}),
    ...(isSafePropertyKey(propertyKey) ? { propertyKey } : {}),
    ...(previousDecision === 'approved' || previousDecision === 'ignored' ? { previousDecision } : {}),
  })
}

export function validateApprovalActionAgainstPendingSet(
  action: HostCardAction,
  renderedPendingKeys?: ReadonlySet<string>,
): boolean {
  if (!MUTATION_ACTION_IDS.has(action.actionId)) return true
  if (action.actionId === 'approve_all_properties') {
    return validateApproveAllItems(readOwn(action.payload, 'items'), renderedPendingKeys)
  }
  const key = readOwn(action.payload, 'key')
  if (!isSafePropertyKey(key)) return false
  if (renderedPendingKeys !== undefined && !renderedPendingKeys.has(key)) return false
  if (action.actionId === 'approve_property') {
    return sanitizeDescription(readOwn(action.payload, 'description')) !== undefined
  }
  return true
}

function validateApproveAllItems(raw: unknown, renderedPendingKeys?: ReadonlySet<string>): boolean {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_APPROVAL_BATCH_ITEMS) return false
  return raw.every((entry) => validateSingleApprovalItem(entry, renderedPendingKeys))
}

function validateSingleApprovalItem(entry: unknown, renderedPendingKeys?: ReadonlySet<string>): boolean {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return false
  if (ownKeys(entry).some((key) => isPollutionKey(key))) return false
  const key = readOwn(entry, 'key')
  if (!isSafePropertyKey(key)) return false
  if (renderedPendingKeys !== undefined && !renderedPendingKeys.has(key)) return false
  return sanitizeDescription(readOwn(entry, 'description')) !== undefined
}

export function chooseCardActionDelivery(input: ChooseCardActionDeliveryInput): CardActionDeliveryDecision {
  const { action, hostCapabilities, trustedGesture, renderedPendingKeys } = input
  if (!isSafeActionId(action.actionId) || !isSafeSurfaceId(action.surfaceId)) {
    return { kind: 'blocked', reason: 'disallowed_action' }
  }
  if (action.actionId === 'continue_free_view') {
    return { kind: 'local_only', actionId: action.actionId }
  }
  if (action.actionId === SEND_TO_AGENT_ACTION_ID) {
    return chooseSendToAgentDelivery(action, hostCapabilities, trustedGesture)
  }
  if (action.actionId === 'send_prompt') {
    return chooseSendPromptDelivery(action, hostCapabilities, trustedGesture)
  }
  return chooseToolActionDelivery(action, hostCapabilities, trustedGesture, renderedPendingKeys)
}

function chooseSendToAgentDelivery(
  action: HostCardAction,
  hostCapabilities: HostActionCapabilities,
  trustedGesture: boolean,
): CardActionDeliveryDecision {
  if (!trustedGesture) return { kind: 'blocked', reason: 'untrusted_gesture' }
  if (!hostCapabilities.supportsUiMessage) return { kind: 'unsupported', reason: 'ui_message_unavailable' }
  return {
    kind: 'send_to_agent',
    messageMethod: 'ui/message',
    message: buildSendToAgentMessage(),
    modelContextMethod: 'ui/update-model-context',
    modelContextUpdate: bestEffortModelContextUpdate(action, hostCapabilities),
    modelContextDelivery: 'best_effort',
  }
}

function bestEffortModelContextUpdate(
  action: HostCardAction,
  hostCapabilities: HostActionCapabilities,
): SelectedCardContextSlice | undefined {
  if (!hostCapabilities.supportsUpdateModelContext) return undefined
  return buildSelectedCardContextSlice(action.payload)
}

function chooseSendPromptDelivery(
  action: HostCardAction,
  hostCapabilities: HostActionCapabilities,
  trustedGesture: boolean,
): CardActionDeliveryDecision {
  if (!trustedGesture) return { kind: 'blocked', reason: 'untrusted_gesture' }
  const fixedMessage = buildFixedModelMessage(action)
  const fixedContext = buildFixedModelContextUpdate(action)
  if (fixedMessage === undefined || fixedContext === undefined) {
    return { kind: 'blocked', reason: 'invalid_prompt_payload' }
  }
  if (hostCapabilities.supportsUiMessage) {
    return { kind: 'ui_message', text: fixedMessage, fallbackCopyText: fixedMessage }
  }
  if (hostCapabilities.supportsUpdateModelContext) {
    return { kind: 'ui_update_model_context', context: fixedContext, fallbackCopyText: fixedMessage }
  }
  return { kind: 'unsupported', reason: 'ui_message_unavailable' }
}

function chooseToolActionDelivery(
  action: HostCardAction,
  hostCapabilities: HostActionCapabilities,
  trustedGesture: boolean,
  renderedPendingKeys?: ReadonlySet<string>,
): CardActionDeliveryDecision {
  const toolName = toolNameForAction(action.actionId)
  if (toolName === undefined) return { kind: 'blocked', reason: 'disallowed_action' }
  if (MUTATION_ACTION_IDS.has(action.actionId) && !trustedGesture) {
    return { kind: 'blocked', reason: 'untrusted_gesture' }
  }
  if (!validateApprovalActionAgainstPendingSet(action, renderedPendingKeys)) {
    return { kind: 'blocked', reason: 'invalid_approval_payload' }
  }
  if (!hostCapabilities.supportsToolsCall) {
    return { kind: 'unsupported', reason: 'tools_call_unavailable' }
  }
  return { kind: 'tools_call', toolName, actionId: action.actionId, payload: action.payload }
}
