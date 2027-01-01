/**
 * Strict validator for dynamic A2UI v1.0 surfaces.
 * This file has no imports. The public package and the downstream server validator keep byte-identical copies,
 * and each repository pins its SHA-256 in a drift test.
 */

export const DYNAMIC_BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
export const DYNAMIC_CATALOG_VERSION = 'a2ui-basic-1.0';
export const DYNAMIC_MAXIMUM_PAYLOAD_BYTES = 32_768;
export const DYNAMIC_MAXIMUM_FALLBACK_BYTES = 4_096;
export const DYNAMIC_MAXIMUM_COPY_PROMPT_BYTES = 1_024;
export const DYNAMIC_MAXIMUM_TEXT_BYTES_PER_VALUE = 256;
export const DYNAMIC_MAXIMUM_COMPONENT_COUNT = 80;
export const DYNAMIC_MAXIMUM_CHILDREN_PER_CONTAINER = 8;
export const DYNAMIC_MAXIMUM_LIST_ITEM_COUNT = 12;
export const DYNAMIC_MAXIMUM_TAB_COUNT = 4;
export const DYNAMIC_MAXIMUM_TREE_DEPTH = 6;

const MAXIMUM_POLLUTION_SCAN_DEPTH = 32;
const ROOT_COMPONENT_ID = 'root';
const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const COMPONENT_ID_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const BINDING_SYNTAX = '${';
const UNSAFE_COPY_PROMPT_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}\u2800]/u;
const UTF8_ENCODER = new TextEncoder();

export const PRESENTATION_LAYOUT_VALUES = [
  'cohort_comparison',
  'anomaly_timeline',
  'multi_metric_side_by_side',
  'filtered_journey_slice'
] as const;

export type DynamicA2uiPresentationLayout = (typeof PRESENTATION_LAYOUT_VALUES)[number];

export const PRESENTATION_LAYOUTS: ReadonlySet<string> = new Set(PRESENTATION_LAYOUT_VALUES);

export type PresentationLayoutParseResult =
  | { readonly status: 'absent' }
  | { readonly status: 'valid'; readonly presentationLayout: DynamicA2uiPresentationLayout }
  | { readonly status: 'invalid' };

const TEXT_VARIANTS: ReadonlySet<string> = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'caption', 'body']);
const ORIENTATIONS: ReadonlySet<string> = new Set(['horizontal', 'vertical']);
const ALLOWED_ICON_NAMES: ReadonlySet<string> = new Set([
  'accountCircle',
  'add',
  'arrowBack',
  'arrowForward',
  'attachFile',
  'calendarToday',
  'call',
  'camera',
  'check',
  'close',
  'delete',
  'download',
  'edit',
  'event',
  'error',
  'fastForward',
  'favorite',
  'favoriteOff',
  'folder',
  'help',
  'home',
  'info',
  'locationOn',
  'lock',
  'lockOpen',
  'mail',
  'menu',
  'moreVert',
  'moreHoriz',
  'notificationsOff',
  'notifications',
  'pause',
  'payment',
  'person',
  'phone',
  'photo',
  'play',
  'print',
  'refresh',
  'rewind',
  'search',
  'send',
  'settings',
  'share',
  'shoppingCart',
  'skipNext',
  'skipPrevious',
  'star',
  'starHalf',
  'starOff',
  'stop',
  'upload',
  'visibility',
  'visibilityOff',
  'volumeDown',
  'volumeMute',
  'volumeOff',
  'volumeUp',
  'warning'
]);

type DynamicTextVariant = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'caption' | 'body';
type DynamicOrientation = 'horizontal' | 'vertical';

type DynamicComponentFields =
  | { readonly component: 'Text'; readonly text: string; readonly variant?: DynamicTextVariant }
  | { readonly component: 'Icon'; readonly name: string }
  | { readonly component: 'Row' | 'Column'; readonly children: readonly string[] }
  | { readonly component: 'List'; readonly children: readonly string[]; readonly direction?: DynamicOrientation }
  | { readonly component: 'Card'; readonly child: string }
  | { readonly component: 'Tabs'; readonly tabs: readonly { readonly title: string; readonly child: string }[] }
  | { readonly component: 'Divider'; readonly axis?: DynamicOrientation };

export type DynamicA2uiComponent = DynamicComponentFields & { readonly id: string };

export type DynamicA2uiComponentType = DynamicA2uiComponent['component'];

export interface DynamicA2uiCreateSurfaceMessage {
  readonly version: '1.0';
  readonly createSurface: {
    readonly surfaceId: string;
    readonly catalogId: typeof DYNAMIC_BASIC_CATALOG_ID;
    readonly components: readonly DynamicA2uiComponent[];
  };
}

export interface DynamicA2uiSurfaceEnvelope {
  readonly envelopeVersion: '1.0';
  readonly surfaceKind: 'dynamic';
  readonly surfaceId: string;
  readonly catalogVersion: typeof DYNAMIC_CATALOG_VERSION;
  readonly catalogId: typeof DYNAMIC_BASIC_CATALOG_ID;
  readonly presentationLayout: DynamicA2uiPresentationLayout;
  readonly messages: readonly [DynamicA2uiCreateSurfaceMessage];
  readonly fallbackMarkdown: string;
  readonly copyPromptText?: string;
}

export const DYNAMIC_A2UI_VALIDATION_FAILURE_CODES = [
  'payload_too_large',
  'invalid_json_snapshot',
  'prototype_pollution',
  'invalid_envelope',
  'unknown_envelope_key',
  'unsupported_version',
  'catalog_mismatch',
  'presentation_layout_invalid',
  'surface_id_invalid',
  'surface_id_mismatch',
  'message_count_invalid',
  'message_type_not_allowed',
  'data_model_not_allowed',
  'component_type_not_allowed',
  'component_property_not_allowed',
  'component_property_value_invalid',
  'binding_not_allowed',
  'action_not_allowed',
  'template_children_not_allowed',
  'component_id_invalid',
  'duplicate_component_id',
  'missing_root',
  'dangling_component_reference',
  'unreachable_component',
  'component_has_multiple_parents',
  'tree_too_deep',
  'too_many_components',
  'too_many_children',
  'too_many_list_items',
  'too_many_tabs',
  'text_too_many_bytes',
  'fallback_missing',
  'fallback_too_many_bytes'
] as const;

export type DynamicA2uiValidationFailureCode = (typeof DYNAMIC_A2UI_VALIDATION_FAILURE_CODES)[number];

export type DynamicA2uiValidationResult =
  | { readonly ok: true; readonly surface: DynamicA2uiSurfaceEnvelope }
  | { readonly ok: false; readonly failureCodes: readonly DynamicA2uiValidationFailureCode[] };

type JsonRecord = Readonly<Record<string, unknown>>;
type FailureCode = DynamicA2uiValidationFailureCode;
type CheckOutcome = FailureCode | undefined;
type CheckStage = () => CheckOutcome;

const POLLUTION_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const REQUIRED_ENVELOPE_KEYS = [
  'envelopeVersion',
  'surfaceKind',
  'surfaceId',
  'catalogVersion',
  'catalogId',
  'presentationLayout',
  'messages',
  'fallbackMarkdown'
] as const;
const ENVELOPE_KEYS: ReadonlySet<string> = new Set([...REQUIRED_ENVELOPE_KEYS, 'copyPromptText']);
const MESSAGE_KEYS: ReadonlySet<string> = new Set(['version', 'createSurface']);
const CREATE_SURFACE_KEYS: ReadonlySet<string> = new Set(['surfaceId', 'catalogId', 'components']);
const ACTION_KEYS: ReadonlySet<string> = new Set(['action', 'event', 'functionCall', 'userMessage', 'context', '@checks']);
const BINDING_KEYS: ReadonlySet<string> = new Set(['@call', '@index', '@path']);
const TAB_KEYS: ReadonlySet<string> = new Set(['title', 'child']);

function exceedsByteLimit(text: string, maximumBytes: number): boolean {
  return text.length > maximumBytes || UTF8_ENCODER.encode(text).length > maximumBytes;
}

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function itemsOf(value: unknown): readonly unknown[] {
  return isJsonArray(value) ? value : [];
}

function recordOf(value: unknown): JsonRecord {
  return isJsonRecord(value) ? value : {};
}

function readOwn(record: JsonRecord, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function failWhen(failed: boolean, code: FailureCode): CheckOutcome {
  return failed ? code : undefined;
}

function firstFailure(stages: readonly CheckStage[], index = 0): CheckOutcome {
  const stage = stages[index];
  if (stage === undefined) return undefined;
  return stage() ?? firstFailure(stages, index + 1);
}

function firstItemFailure<Item>(items: readonly Item[], check: (item: Item) => CheckOutcome, index = 0): CheckOutcome {
  if (index >= items.length) return undefined;
  return check(items[index]) ?? firstItemFailure(items, check, index + 1);
}

function hasUnlistedKey(record: JsonRecord, allowedKeys: ReadonlySet<string>): boolean {
  return Object.keys(record).some(key => !allowedKeys.has(key));
}

function hasListedKey(record: JsonRecord, listedKeys: ReadonlySet<string>): boolean {
  return Object.keys(record).some(key => listedKeys.has(key));
}

function isPresentationLayout(value: unknown): value is DynamicA2uiPresentationLayout {
  return typeof value === 'string' && PRESENTATION_LAYOUTS.has(value);
}

export function parsePresentationLayout(toolArguments: unknown): PresentationLayoutParseResult {
  if (!isJsonRecord(toolArguments) || !Object.hasOwn(toolArguments, 'presentationLayout')) {
    return { status: 'absent' };
  }
  const presentationLayout = toolArguments.presentationLayout;
  if (!isPresentationLayout(presentationLayout)) return { status: 'invalid' };
  return { status: 'valid', presentationLayout };
}

/** Returns the text when it is safe to copy, otherwise undefined. */
export function validateDynamicCopyPromptText(copyPromptText: unknown): string | undefined {
  if (typeof copyPromptText !== 'string') return undefined;
  if (exceedsByteLimit(copyPromptText, DYNAMIC_MAXIMUM_COPY_PROMPT_BYTES)) return undefined;
  if (copyPromptText.trim().length === 0) return undefined;
  if (UNSAFE_COPY_PROMPT_CHARACTER.test(copyPromptText)) return undefined;
  if (copyPromptText.includes(BINDING_SYNTAX)) return undefined;
  return copyPromptText;
}

export function dynamicSurfaceIdFor(presentationLayout: string, projectId: string): string {
  return `foggle_dynamic_${presentationLayout}_${projectId}`;
}

function hasPollutionKey(value: unknown, depth: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (depth > MAXIMUM_POLLUTION_SCAN_DEPTH) return true;
  if (isJsonArray(value)) return value.some(item => hasPollutionKey(item, depth + 1));
  return Object.entries(value).some(([key, item]) => POLLUTION_KEYS.has(key) || hasPollutionKey(item, depth + 1));
}

function isValidSurfaceId(presentationLayout: unknown, surfaceId: unknown): boolean {
  if (!isPresentationLayout(presentationLayout) || typeof surfaceId !== 'string') return false;
  const prefix = dynamicSurfaceIdFor(presentationLayout, '');
  return surfaceId.startsWith(prefix) && PROJECT_ID_PATTERN.test(surfaceId.slice(prefix.length));
}

function checkFallback(fallbackMarkdown: unknown): CheckOutcome {
  if (!isNonEmptyString(fallbackMarkdown)) return 'fallback_missing';
  return failWhen(exceedsByteLimit(fallbackMarkdown, DYNAMIC_MAXIMUM_FALLBACK_BYTES), 'fallback_too_many_bytes');
}

function checkEnvelope(envelope: JsonRecord): CheckOutcome {
  const read = (key: string): unknown => readOwn(envelope, key);
  return firstFailure([
    () => failWhen(hasUnlistedKey(envelope, ENVELOPE_KEYS), 'unknown_envelope_key'),
    () => failWhen(read('envelopeVersion') !== '1.0', 'unsupported_version'),
    () => failWhen(read('surfaceKind') !== 'dynamic', 'invalid_envelope'),
    () => failWhen(read('catalogVersion') !== DYNAMIC_CATALOG_VERSION, 'unsupported_version'),
    () => failWhen(read('catalogId') !== DYNAMIC_BASIC_CATALOG_ID, 'catalog_mismatch'),
    () => failWhen(parsePresentationLayout(envelope).status !== 'valid', 'presentation_layout_invalid'),
    () => failWhen(!isValidSurfaceId(read('presentationLayout'), read('surfaceId')), 'surface_id_invalid'),
    () => checkFallback(read('fallbackMarkdown'))
  ]);
}

interface PropertyRule {
  readonly accepts: (value: unknown) => boolean;
  readonly optional: boolean;
  readonly expectsLiteral: boolean;
}

interface ComponentRules {
  readonly properties: ReadonlyMap<string, PropertyRule>;
  readonly checkCounts: (component: JsonRecord) => CheckOutcome;
  readonly literals: (component: JsonRecord) => readonly unknown[];
  readonly referencedIds: (component: JsonRecord) => readonly unknown[];
}

const NO_FAILURE = (): CheckOutcome => undefined;
const NO_ITEMS = (): readonly unknown[] => [];

const isLiteral = (value: unknown): boolean => typeof value === 'string';
const isLiteralList = (value: unknown): boolean => isJsonArray(value) && value.every(isLiteral);
const isOneOf = (allowed: ReadonlySet<string>) => (value: unknown): boolean =>
  typeof value === 'string' && allowed.has(value);

const literalRule: PropertyRule = { accepts: isLiteral, optional: false, expectsLiteral: true };
const childListRule: PropertyRule = { accepts: isLiteralList, optional: false, expectsLiteral: false };
const requiredChoice = (allowed: ReadonlySet<string>): PropertyRule =>
  ({ accepts: isOneOf(allowed), optional: false, expectsLiteral: true });
const optionalChoice = (allowed: ReadonlySet<string>): PropertyRule =>
  ({ accepts: isOneOf(allowed), optional: true, expectsLiteral: true });

function isValidTab(tab: unknown): boolean {
  return isJsonRecord(tab) && isLiteral(readOwn(tab, 'title')) && isLiteral(readOwn(tab, 'child'));
}

function tabsOf(component: JsonRecord): readonly JsonRecord[] {
  return itemsOf(readOwn(component, 'tabs')).map(recordOf);
}

function propertyTable(entries: readonly (readonly [string, PropertyRule])[]): ReadonlyMap<string, PropertyRule> {
  // The identifier is checked with the tree, so a bad identifier reports component_id_invalid.
  return new Map<string, PropertyRule>([
    ['id', { accepts: () => true, optional: true, expectsLiteral: false }],
    ['component', literalRule],
    ...entries
  ]);
}

function leafRules(entries: readonly (readonly [string, PropertyRule])[]): ComponentRules {
  return { properties: propertyTable(entries), checkCounts: NO_FAILURE, literals: NO_ITEMS, referencedIds: NO_ITEMS };
}

function containerRules(
  maximumCount: number,
  overflowCode: FailureCode,
  entries: readonly (readonly [string, PropertyRule])[]
): ComponentRules {
  return {
    properties: propertyTable([['children', childListRule], ...entries]),
    checkCounts: component => {
      const children = readOwn(component, 'children');
      if (!isJsonArray(children)) return 'template_children_not_allowed';
      return failWhen(children.length > maximumCount, overflowCode);
    },
    literals: component => itemsOf(readOwn(component, 'children')),
    referencedIds: component => itemsOf(readOwn(component, 'children'))
  };
}

const CONTAINER_RULES = containerRules(DYNAMIC_MAXIMUM_CHILDREN_PER_CONTAINER, 'too_many_children', []);

const COMPONENT_RULES: ReadonlyMap<unknown, ComponentRules> = new Map<unknown, ComponentRules>([
  ['Text', leafRules([['text', literalRule], ['variant', optionalChoice(TEXT_VARIANTS)]])],
  ['Icon', leafRules([['name', requiredChoice(ALLOWED_ICON_NAMES)]])],
  ['Row', CONTAINER_RULES],
  ['Column', CONTAINER_RULES],
  ['List', containerRules(DYNAMIC_MAXIMUM_LIST_ITEM_COUNT, 'too_many_list_items', [['direction', optionalChoice(ORIENTATIONS)]])],
  ['Card', { ...leafRules([['child', literalRule]]), referencedIds: component => [readOwn(component, 'child')] }],
  ['Tabs', {
    properties: propertyTable([['tabs', {
      accepts: value => isJsonArray(value) && value.length > 0 && value.every(isValidTab),
      optional: false,
      expectsLiteral: false
    }]]),
    checkCounts: component => failWhen(itemsOf(readOwn(component, 'tabs')).length > DYNAMIC_MAXIMUM_TAB_COUNT, 'too_many_tabs'),
    literals: component => tabsOf(component).flatMap(tab => [readOwn(tab, 'title'), readOwn(tab, 'child')]),
    referencedIds: component => tabsOf(component).map(tab => readOwn(tab, 'child'))
  }],
  ['Divider', leafRules([['axis', optionalChoice(ORIENTATIONS)]])]
]);

interface TypedComponent {
  readonly fields: JsonRecord;
  readonly rules: ComponentRules;
}

function nestedRecords({ fields }: TypedComponent): readonly JsonRecord[] {
  return fields.component === 'Tabs' ? [fields, ...tabsOf(fields)] : [fields];
}

function presentProperties({ fields, rules }: TypedComponent): readonly (readonly [PropertyRule, unknown])[] {
  return [...rules.properties]
    .filter(([key]) => Object.hasOwn(fields, key))
    .map(([key, rule]) => [rule, fields[key]] as const);
}

function nestedLiterals(component: TypedComponent): readonly unknown[] {
  return [component.fields.id, ...component.rules.literals(component.fields)];
}

function isBindingValue(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function checkActionKeys(component: TypedComponent): CheckOutcome {
  return failWhen(nestedRecords(component).some(record => hasListedKey(record, ACTION_KEYS)), 'action_not_allowed');
}

function checkPropertyKeys(component: TypedComponent): CheckOutcome {
  if (nestedRecords(component).some(record => hasListedKey(record, BINDING_KEYS))) return 'binding_not_allowed';
  const { fields, rules } = component;
  return failWhen(
    Object.keys(fields).some(key => !rules.properties.has(key))
      || nestedRecords(component).slice(1).some(tab => hasUnlistedKey(tab, TAB_KEYS)),
    'component_property_not_allowed'
  );
}

function checkTextBytes(component: TypedComponent): CheckOutcome {
  const values = [...presentProperties(component).map(([, value]) => value), ...component.rules.literals(component.fields)];
  return failWhen(
    values.some(value => typeof value === 'string' && exceedsByteLimit(value, DYNAMIC_MAXIMUM_TEXT_BYTES_PER_VALUE)),
    'text_too_many_bytes'
  );
}

function checkBindings(component: TypedComponent): CheckOutcome {
  const properties = presentProperties(component);
  const values = [...properties.map(([, value]) => value), ...component.rules.literals(component.fields)];
  const literalValues = [...properties.filter(([rule]) => rule.expectsLiteral).map(([, value]) => value), ...nestedLiterals(component)];
  return failWhen(
    literalValues.some(isBindingValue) || values.some(value => typeof value === 'string' && value.includes(BINDING_SYNTAX)),
    'binding_not_allowed'
  );
}

function checkPropertyValues({ fields, rules }: TypedComponent): CheckOutcome {
  const isInvalid = [...rules.properties].some(([key, rule]) => {
    if (!Object.hasOwn(fields, key)) return !rule.optional;
    return !rule.accepts(fields[key]);
  });
  return failWhen(isInvalid, 'component_property_value_invalid');
}

const COMPONENT_STAGES: readonly ((component: TypedComponent) => CheckOutcome)[] = [
  checkActionKeys,
  checkPropertyKeys,
  ({ fields, rules }) => rules.checkCounts(fields),
  checkTextBytes,
  checkBindings,
  checkPropertyValues
];

function isValidComponentId(componentId: unknown): boolean {
  return typeof componentId === 'string' && COMPONENT_ID_PATTERN.test(componentId) && !POLLUTION_KEYS.has(componentId);
}

type ChildIndex = ReadonlyMap<unknown, readonly unknown[]>;

interface TreeLevel {
  readonly visited: readonly unknown[];
  readonly tooDeep: boolean;
}

function walkTree(childrenById: ChildIndex, level: readonly unknown[], depth: number, visited: readonly unknown[]): TreeLevel {
  if (level.length === 0) return { visited, tooDeep: false };
  if (depth > DYNAMIC_MAXIMUM_TREE_DEPTH) return { visited, tooDeep: true };
  const nextLevel = level.flatMap(componentId => childrenById.get(componentId) ?? []);
  return walkTree(childrenById, nextLevel, depth + 1, [...visited, ...level]);
}

function checkTree(components: readonly TypedComponent[]): CheckOutcome {
  const componentIds = components.map(({ fields }) => readOwn(fields, 'id'));
  const invalidId = failWhen(!componentIds.every(isValidComponentId), 'component_id_invalid');
  if (invalidId !== undefined) return invalidId;

  const childrenById: ChildIndex = new Map(
    components.map(({ fields, rules }) => [fields.id, rules.referencedIds(fields)] as const)
  );
  const references = [...childrenById.values()].flat();
  const structuralFailure = firstFailure([
    () => failWhen(childrenById.size !== componentIds.length, 'duplicate_component_id'),
    () => failWhen(!childrenById.has(ROOT_COMPONENT_ID), 'missing_root'),
    () => failWhen(references.some(reference => !childrenById.has(reference)), 'dangling_component_reference'),
    // The root has no parent, so any edge into it is an extra parent.
    () => failWhen(
      references.includes(ROOT_COMPONENT_ID) || new Set(references).size !== references.length,
      'component_has_multiple_parents'
    )
  ]);
  if (structuralFailure !== undefined) return structuralFailure;

  const walk = walkTree(childrenById, [ROOT_COMPONENT_ID], 0, []);
  if (walk.tooDeep) return 'tree_too_deep';
  return failWhen(walk.visited.length !== childrenById.size, 'unreachable_component');
}

function checkComponents(candidates: readonly unknown[]): CheckOutcome {
  if (candidates.length > DYNAMIC_MAXIMUM_COMPONENT_COUNT) return 'too_many_components';
  const components = candidates.flatMap(candidate => {
    const fields = recordOf(candidate);
    const rules = COMPONENT_RULES.get(readOwn(fields, 'component'));
    return rules === undefined ? [] : [{ fields, rules }];
  });
  if (components.length !== candidates.length) return 'component_type_not_allowed';
  return firstItemFailure(COMPONENT_STAGES, stage => firstItemFailure(components, stage)) ?? checkTree(components);
}

function checkCreatedSurface(createdSurface: unknown, surfaceId: unknown): CheckOutcome {
  if (!isJsonRecord(createdSurface)) return 'invalid_envelope';
  const components = readOwn(createdSurface, 'components');
  return firstFailure([
    () => failWhen(Object.hasOwn(createdSurface, 'dataModel'), 'data_model_not_allowed'),
    () => failWhen(hasUnlistedKey(createdSurface, CREATE_SURFACE_KEYS), 'unknown_envelope_key'),
    () => failWhen(readOwn(createdSurface, 'catalogId') !== DYNAMIC_BASIC_CATALOG_ID, 'catalog_mismatch'),
    () => failWhen(readOwn(createdSurface, 'surfaceId') !== surfaceId, 'surface_id_mismatch'),
    () => failWhen(itemsOf(components).length === 0, 'missing_root'),
    () => checkComponents(itemsOf(components))
  ]);
}

function checkMessages(messages: unknown, surfaceId: unknown): CheckOutcome {
  if (!isJsonArray(messages) || messages.length !== 1) return 'message_count_invalid';
  const message = recordOf(messages[0]);
  if (!Object.hasOwn(message, 'createSurface') || hasUnlistedKey(message, MESSAGE_KEYS)) {
    return 'message_type_not_allowed';
  }
  if (readOwn(message, 'version') !== '1.0') return 'unsupported_version';
  return checkCreatedSurface(message.createSurface, surfaceId);
}

type Snapshot = { readonly serialized: string; readonly value: unknown };

function takeSnapshot(untrustedSurface: unknown): Snapshot | undefined {
  try {
    const snapshot: unknown = JSON.parse(JSON.stringify(untrustedSurface));
    return { serialized: JSON.stringify(snapshot), value: snapshot };
  } catch {
    return undefined;
  }
}

function rejected(code: FailureCode): DynamicA2uiValidationResult {
  return { ok: false, failureCodes: [code] };
}

function checkSnapshot({ serialized, value }: Snapshot): CheckOutcome {
  return firstFailure([
    () => failWhen(exceedsByteLimit(serialized, DYNAMIC_MAXIMUM_PAYLOAD_BYTES), 'payload_too_large'),
    () => failWhen(hasPollutionKey(value, 0), 'prototype_pollution'),
    () => failWhen(!isJsonRecord(value), 'invalid_envelope'),
    () => checkEnvelope(recordOf(value)),
    () => checkMessages(readOwn(recordOf(value), 'messages'), readOwn(recordOf(value), 'surfaceId'))
  ]);
}

export function validateDynamicA2uiSurface(untrustedSurface: unknown): DynamicA2uiValidationResult {
  const snapshot = takeSnapshot(untrustedSurface);
  if (snapshot === undefined) return rejected('invalid_json_snapshot');
  const failureCode = checkSnapshot(snapshot);
  if (failureCode !== undefined) return rejected(failureCode);

  // checkSnapshot proved every field of the envelope except the optional copyPromptText.
  const { copyPromptText, ...validatedSurface } = snapshot.value as DynamicA2uiSurfaceEnvelope;
  const safeCopyPromptText = validateDynamicCopyPromptText(copyPromptText);
  if (safeCopyPromptText === undefined) return { ok: true, surface: validatedSurface };
  return { ok: true, surface: { ...validatedSurface, copyPromptText: safeCopyPromptText } };
}
