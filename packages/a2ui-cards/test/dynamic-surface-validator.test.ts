import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BASIC_CATALOG_ID, BASIC_COMPONENT_TYPES, BASIC_FUNCTION_NAMES, ICON_NAMES } from '../src/catalog.js'
import { ingestMessages } from '../src/protocol/surfaceState.js'
import {
  DYNAMIC_A2UI_VALIDATION_FAILURE_CODES,
  DYNAMIC_BASIC_CATALOG_ID,
  PRESENTATION_LAYOUT_VALUES,
  parsePresentationLayout,
  validateDynamicA2uiSurface,
  validateDynamicCopyPromptText,
  type DynamicA2uiComponent,
} from '../src/security/dynamicSurfaceValidator.js'
import { validateAgentToRenderer } from '../src/security/schema.js'
import { SHARED_VECTORS, SINGLE_TEXT, envelopeWith, keepsCopyPrompt, sharedEnvelope } from './dynamicSurfaceFixtures.js'

const ALLOWED_TYPES: ReadonlySet<string> = new Set(['Text', 'Icon', 'Row', 'Column', 'List', 'Card', 'Tabs', 'Divider'])
const BANNED_COPY = /proj_|\baggregate\b|groupBy|\btemplate\b|\brows\b|\bmeasures\b|suppressedGroups|actorKind|\$metric|\$route/

function codesFor(input: unknown): readonly string[] {
  const result = validateDynamicA2uiSurface(input)
  return result.ok ? [] : result.failureCodes
}

const componentsCodes = (components: readonly unknown[]) => codesFor(envelopeWith(components))
const passing = SHARED_VECTORS.filter((vector) => vector.expectOk)
const characters = (...codePoints: readonly number[]) => codePoints.map((point) => String.fromCodePoint(point))
const codePointRange = (first: number, last: number) =>
  characters(...Array.from({ length: last - first + 1 }, (_, offset) => first + offset))

function visibleStrings(component: DynamicA2uiComponent): readonly string[] {
  if (component.component === 'Text') return [component.text]
  if (component.component === 'Tabs') return component.tabs.map((tab) => tab.title)
  return []
}

function elapsedMilliseconds(run: () => void): number {
  const started = performance.now()
  run()
  return performance.now() - started
}

function wideSurface(leafText: string): readonly unknown[] {
  const groups = Array.from({ length: 8 }, (_, index) => `group_${index}`)
  const leaves = (group: string, index: number) => Array.from({ length: index < 7 ? 9 : 8 }, (_, leaf) => `${group}_${leaf}`)
  return [
    { id: 'root', component: 'Column', children: groups },
    ...groups.flatMap((group, index) => [
      { id: group, component: 'List', children: leaves(group, index) },
      ...leaves(group, index).map((id) => ({ id, component: 'Text', text: leafText })),
    ]),
  ]
}

describe('shared dynamic surface vectors', () => {
  it.each(SHARED_VECTORS)('$name', (vector) => {
    const result = validateDynamicA2uiSurface(vector.input)
    expect(result.ok).toBe(vector.expectOk)
    expect(result.ok ? [] : result.failureCodes).toEqual(vector.failureCodes)
    if (!result.ok) return expect(Object.keys(result)).toEqual(['ok', 'failureCodes'])
    expect(Object.hasOwn(result.surface, 'copyPromptText')).toBe(keepsCopyPrompt(vector))
  })

  it('covers every failure code and every layout', () => {
    const covered = new Set(SHARED_VECTORS.flatMap((vector) => vector.failureCodes))
    expect(covered).toEqual(new Set(DYNAMIC_A2UI_VALIDATION_FAILURE_CODES))
    expect(new Set(passing.map((vector) => sharedEnvelope(vector.name).presentationLayout))).toEqual(new Set(PRESENTATION_LAYOUT_VALUES))
    const types = sharedEnvelope('all eight read-only primitives').messages[0].createSurface.components.map(({ component }) => component)
    expect(new Set(types)).toEqual(ALLOWED_TYPES)
  })

  it.each(passing)('$name conforms to the A2UI v1.0 schema and copy rules', (vector) => {
    const surface = sharedEnvelope(vector.name)
    expect(validateAgentToRenderer(surface.messages[0])).toEqual({ ok: true })
    expect(ingestMessages(surface.messages).ok).toBe(true)
    const copy = [...surface.messages[0].createSurface.components.flatMap(visibleStrings), surface.fallbackMarkdown, surface.copyPromptText ?? '']
    expect(copy.filter((text) => BANNED_COPY.test(text))).toEqual([])
  })
})

describe('validator boundary', () => {
  it('has no imports and touches no DOM, Lit, or ajv API', () => {
    const source = readFileSync(join(process.cwd(), 'packages/a2ui-cards/src/security/dynamicSurfaceValidator.ts'), 'utf8')
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/^\s*import\b|\bimport\(|\brequire\(|\bfrom\s+'/m)
    expect(code).not.toMatch(/\b(?:document|window|navigator|customElements|HTMLElement|LitElement|ajv|Ajv)\b/)
  })

  it('pins the SHA-256 digest of dynamicSurfaceValidator.ts to the downstream server validator copy', () => {
    const validatorSource = readFileSync(join(process.cwd(), 'packages/a2ui-cards/src/security/dynamicSurfaceValidator.ts'))
    const validatorDigest = createHash('sha256').update(validatorSource).digest('hex')
    expect(validatorDigest).toBe('db8e1df72c8fb87a5aa63e089bfe9b587cd1893fc872a8a85034e4e7a8078591')
  })

  it('pins the same catalog and icon names as the renderer', () => {
    expect(DYNAMIC_BASIC_CATALOG_ID).toBe(BASIC_CATALOG_ID)
    expect(ICON_NAMES.filter((name) => componentsCodes([{ id: 'root', component: 'Icon', name }]).length > 0)).toEqual([])
  })
})

describe('validateDynamicA2uiSurface', () => {
  it('rejects values that cannot be snapshotted', () => {
    const circular: Record<string, unknown> = envelopeWith(SINGLE_TEXT)
    const selfReferencing = Object.assign(circular, { self: circular })
    const throwing = { toJSON: () => { throw new Error('boom') } }
    const unserializable = [undefined, 10n, selfReferencing, throwing]
    unserializable.forEach((input) => expect(codesFor(input)).toEqual(['invalid_json_snapshot']))
  })

  it('returns a detached snapshot', () => {
    const input = sharedEnvelope('cohort_comparison recipe')
    const result = validateDynamicA2uiSurface(input)
    expect(result.ok && result.surface).toEqual(input)
    expect(result.ok && result.surface.messages).not.toBe(input.messages)
  })

  it.each(['__proto__', 'constructor', 'prototype'])('rejects the %s key anywhere', (key) => {
    expect(codesFor(envelopeWith(SINGLE_TEXT, { copyPromptText: JSON.parse(`{"${key}":{}}`) }))).toEqual(['prototype_pollution'])
  })

  it.each(['constructor', '__proto__'])('rejects %s as a component id', (id) => {
    expect(componentsCodes([{ id: 'root', component: 'Card', child: id }, { id, component: 'Divider' }])).toEqual(['component_id_invalid'])
  })

  it('parses presentationLayout from own string properties only', () => {
    expect(parsePresentationLayout({})).toEqual({ status: 'absent' })
    expect(parsePresentationLayout(Object.create({ presentationLayout: 'cohort_comparison' }))).toEqual({ status: 'absent' })
    expect(parsePresentationLayout({ presentationLayout: 'anomaly_timeline' })).toEqual({ status: 'valid', presentationLayout: 'anomaly_timeline' })
    const invalidLayouts = ['constructor', '__proto__', 7, {}, '']
    invalidLayouts.forEach((presentationLayout) => {
      expect(codesFor(envelopeWith(SINGLE_TEXT, { presentationLayout }))).toEqual(['presentation_layout_invalid'])
    })
  })

  it.each(['updateComponents', 'updateDataModel', 'deleteSurface', 'callRendererFunction', 'agentFunctionResponse', 'callFunction'])('rejects %s messages', (type) => {
    expect(codesFor(envelopeWith(SINGLE_TEXT, { messages: [{ version: '1.0', [type]: {} }] }))).toEqual(['message_type_not_allowed'])
  })

  it('rejects sendDataModel and a missing fallback', () => {
    const { messages, fallbackMarkdown: _omitted, ...rest } = envelopeWith(SINGLE_TEXT)
    expect(codesFor({ ...rest, messages })).toEqual(['fallback_missing'])
    const withSend = [{ version: '1.0', createSurface: { ...messages[0]!.createSurface, sendDataModel: true } }]
    expect(codesFor(envelopeWith(SINGLE_TEXT, { messages: withSend }))).toEqual(['unknown_envelope_key'])
  })

  it('rejects every other component type', () => {
    const rejected = [...BASIC_COMPONENT_TYPES.filter((type) => !ALLOWED_TYPES.has(type)), 'script', 'style', 'svg', 'my-element', 'constructor']
    rejected.forEach((component) => expect(componentsCodes([{ id: 'root', component }])).toEqual(['component_type_not_allowed']))
  })

  it.each(['weight', 'justify', 'align', '@catalogId', '@metadata', 'metadata', 'sendDataModel', '@accessibility', 'accessibility'])('rejects the %s property', (key) => {
    expect(componentsCodes([{ id: 'root', component: 'Row', children: [], [key]: 'start' }])).toEqual(['component_property_not_allowed'])
  })

  it('rejects every function call and nested binding', () => {
    BASIC_FUNCTION_NAMES.forEach((name) => {
      const text = { '@call': 'formatString', args: { value: { '@call': name, args: {} } } }
      expect(componentsCodes([{ id: 'root', component: 'Text', text }])).toEqual(['binding_not_allowed'])
    })
    const tabs = [{ title: { '@path': '/title' }, child: 'leaf' }]
    expect(componentsCodes([{ id: 'root', component: 'Tabs', tabs }, { id: 'leaf', component: 'Divider' }])).toEqual(['binding_not_allowed'])
    expect(componentsCodes([{ id: 'root', component: 'Tabs', tabs: [{ title: 't', child: 'root', action: {} }] }])).toEqual(['action_not_allowed'])
    expect(componentsCodes([{ id: 'root', component: 'Column', '@checks': [{ '@call': 'required' }], children: [] }])).toEqual(['action_not_allowed'])
  })

  it.each(['action', 'event', 'functionCall', 'userMessage', 'context', '@checks'])('rejects the %s action key', (key) => {
    expect(componentsCodes([{ ...SINGLE_TEXT[0], [key]: { event: { name: 'send_prompt' } } }])).toEqual(['action_not_allowed'])
  })

  it.each([{ '@path': '/a' }, { '@index': {} }, { '@call': 'regex' }, ['a']])('rejects the binding value %j', (text) => {
    expect(componentsCodes([{ id: 'root', component: 'Text', text }])).toEqual(['binding_not_allowed'])
  })

  it.each([
    [{ id: 'root', component: 'Icon', name: { svgPath: 'M0 0' } }, 'binding_not_allowed'],
    [{ ...SINGLE_TEXT[0], variant: 'giant' }, 'component_property_value_invalid'],
    [{ id: 'root', component: 'Tabs', tabs: [] }, 'component_property_value_invalid'],
    [{ id: 'root', component: 'Card', child: 'root' }, 'component_has_multiple_parents'],
  ])('rejects %j', (component, code) => {
    expect(componentsCodes([component])).toEqual([code])
  })

  it('rejects a detached cycle of three components', () => {
    const cycle = [['a', 'b'], ['b', 'c'], ['c', 'a']].map(([id, child]) => ({ id, component: 'Card', child }))
    expect(componentsCodes([...SINGLE_TEXT, ...cycle])).toEqual(['unreachable_component'])
  })

  it('applies count caps before reading any reference, and rejects quickly', () => {
    const dangling = (count: number) => Array.from({ length: count }, (_, index) => `missing_${index}`)
    const cases: readonly (readonly [readonly unknown[], string])[] = [
      [Array.from({ length: 81 }, () => ({ component: 'Unknown' })), 'too_many_components'],
      [[{ id: 'root', component: 'Column', children: dangling(9) }], 'too_many_children'],
      [[{ id: 'root', component: 'List', children: dangling(2000) }], 'too_many_list_items'],
      [[{ id: 'root', component: 'Tabs', tabs: dangling(5).map((child) => ({ title: child, child })) }], 'too_many_tabs'],
      [[{ id: 'root', component: 'Row', children: { componentId: 'leaf', path: '/items' } }], 'template_children_not_allowed'],
      [[{ id: 'root', component: 'Tabs', tabs: [{ title: 'x'.repeat(257), child: 'missing' }] }], 'text_too_many_bytes'],
      [[{ id: 'root', component: 'Card', child: 'a' }, { id: 'a', component: 'Card', child: 'b' }, { id: 'b', component: 'Card', child: 'root' }], 'component_has_multiple_parents'],
    ]
    cases.forEach(([components, code]) => {
      expect(elapsedMilliseconds(() => expect(componentsCodes(components)).toEqual([code]))).toBeLessThan(250)
    })
    const oversized = envelopeWith(SINGLE_TEXT, { fallbackMarkdown: 'x'.repeat(2_000_000) })
    expect(elapsedMilliseconds(() => expect(codesFor(oversized)).toEqual(['payload_too_large']))).toBeLessThan(1000)
  })

  it('accepts the maximum component count quickly', () => {
    const largest = envelopeWith(wideSurface('x'.repeat(200)))
    expect(largest.messages[0]!.createSurface.components).toHaveLength(80)
    expect(elapsedMilliseconds(() => expect(codesFor(largest)).toEqual([]))).toBeLessThan(250)
  })

  it('accepts the specified heading variants in both the dynamic validator and the A2UI v1.0 schema', () => {
    const surface = envelopeWith([{ id: 'root', component: 'Text', text: 'Title', variant: 'h2' }])
    expect(codesFor(surface)).toEqual([])
    expect(ingestMessages(surface.messages).ok).toBe(true)
  })
})

describe('validateDynamicCopyPromptText', () => {
  it('accepts plain text up to 1,024 UTF-8 bytes', () => {
    const accepted = ['Explain the drop in "Signups".', 'a'.repeat(1024), '😀'.repeat(256), 'Price is $10 {approx}']
    accepted.forEach((text) => {
      expect(validateDynamicCopyPromptText(text)).toBe(text)
    })
    expect(validateDynamicCopyPromptText('a'.repeat(1025))).toBeUndefined()
    expect(validateDynamicCopyPromptText('😀'.repeat(256) + 'a')).toBeUndefined()
  })

  it('rejects every C0, DEL, C1, bidi, and format character', () => {
    const unsafe = [
      ...codePointRange(0x00, 0x1f), ...codePointRange(0x7f, 0x9f), ...codePointRange(0x200b, 0x200f),
      ...codePointRange(0x202a, 0x202e), ...codePointRange(0x2060, 0x2064), ...codePointRange(0x2066, 0x2069),
      ...characters(0xad, 0x61c, 0xfeff, 0xe0001, 0xe007f),
    ]
    expect(unsafe.filter((character) => validateDynamicCopyPromptText(`a${character}b`) !== undefined)).toEqual([])
  })

  it.each([undefined, null, 12, true, {}, ['text'], '', 'run ${openUrl("x")}'])('rejects %j', (value) => {
    expect(validateDynamicCopyPromptText(value)).toBeUndefined()
  })
})
