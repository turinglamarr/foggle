/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FIXED_FALLBACK_SENTENCE, sanitizeDynamicSurfaceFallback } from '../src/dynamicSurface/dynamicSurfaceFallback.js'
import * as dynamicSurfaceView from '../src/dynamicSurface/dynamicSurfaceView.js'
import { renderDynamicA2uiSurface, type FoggleDynamicSurface } from '../src/entries/dynamicSurface.js'
import * as surfaceState from '../src/protocol/surfaceState.js'
import { SHARED_VECTORS, SINGLE_TEXT, envelopeWith, keepsCopyPrompt, sharedEnvelope } from './dynamicSurfaceFixtures.js'

const PRIMITIVE_CLASSES = ['card', 'column', 'text', 'divider', 'tabs', 'row']
const LITERAL_LABELS = ['latency <p95>', 'x <y> z', 'Array<string>', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '/api/*key*/<internal>', '<b></b>']
const PROMPT = 'Explain the difference between groups.'
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mount(input: unknown): Promise<FoggleDynamicSurface> {
  const target = document.createElement('div')
  document.body.append(target)
  const element = renderDynamicA2uiSurface(target, input)
  await element.updateComplete
  return element
}

const find = <Found extends Element = HTMLElement>(element: Element, selector: string) => element.shadowRoot!.querySelector<Found>(selector)
const findAll = (element: Element, selector: string) => [...element.shadowRoot!.querySelectorAll(selector)]
const copyButton = (element: Element) => find<HTMLButtonElement>(element, '.dynamic-surface-copy-button')
const fallbackOf = (element: Element) => find(element, '.dynamic-surface-fallback[role="status"]')
const rejectedWith = (extraFields: Readonly<Record<string, unknown>>) => envelopeWith([{ id: 'root', component: 'Button' }], extraFields)
const withPrompt = (copyPromptText: unknown) => envelopeWith(SINGLE_TEXT, { copyPromptText })
const warnings = () => vi.mocked(console.warn).mock.calls

async function settle(element: FoggleDynamicSurface) {
  await Promise.resolve()
  await Promise.resolve()
  await element.updateComplete
}

async function clickCopy(element: FoggleDynamicSurface) {
  copyButton(element)!.click()
  await settle(element)
}

describe('<foggle-dynamic-surface>', () => {
  it('renders nothing and logs nothing before input arrives', async () => {
    const element = document.createElement('foggle-dynamic-surface') as FoggleDynamicSurface
    document.body.append(element)
    await element.updateComplete
    expect(find(element, '.dynamic-surface')).toBeNull()
    expect(warnings()).toEqual([])
  })

  it.each(SHARED_VECTORS.filter((vector) => vector.expectOk))('renders $name', async (vector) => {
    const element = await mount(vector.input)
    expect(find(element, '.dynamic-surface-body')?.textContent?.trim()).toBeTruthy()
    expect(find(element, 'footer') !== null).toBe(keepsCopyPrompt(vector))
    expect(warnings()).toEqual([])
  })

  it('renders all eight primitives', async () => {
    const element = await mount(sharedEnvelope('all eight read-only primitives'))
    PRIMITIVE_CLASSES.forEach((name) => expect(find(element, `.dynamic-surface-${name}`)).not.toBeNull())
    expect(find(element, 'svg.dynamic-surface-icon')?.getAttribute('aria-hidden')).toBe('true')
    find<HTMLButtonElement>(element, '[role="tab"]:last-child')!.click()
    await element.updateComplete
    expect(find(element, '.dynamic-surface-list')).not.toBeNull()
  })

  it('switches tabs by click and arrow key without emitting events', async () => {
    const element = await mount(sharedEnvelope('all eight read-only primitives'))
    const listener = vi.fn()
    document.body.addEventListener('a2ui-tab-change', listener)
    const panel = () => find(element, '[role="tabpanel"]')!.textContent!.trim()
    expect(panel()).toBe('Shown for review')
    findAll(element, '[role="tab"]').slice(1).forEach((tab) => (tab as HTMLElement).click())
    await element.updateComplete
    expect(panel()).toBe('First item')
    find(element, '[role="tablist"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await element.updateComplete
    expect(panel()).toBe('Shown for review')
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('literal text', () => {
  it.each(LITERAL_LABELS)('shows the Text leaf %s unchanged', async (text) => {
    const element = await mount(envelopeWith([{ id: 'root', component: 'Text', text }]))
    const leaf = find(element, '.dynamic-surface-text')!
    expect(leaf.textContent).toBe(text)
    expect(leaf.children).toHaveLength(0)
  })

  it.each(LITERAL_LABELS)('shows %s unchanged in the fallback, inside and outside code', async (label) => {
    const element = await mount(rejectedWith({ fallbackMarkdown: `${label}\n\`${label}\`` }))
    expect(fallbackOf(element)!.textContent).toBe(label + label)
    expect(fallbackOf(element)!.querySelector('code')?.textContent).toBe(label)
    expect([...fallbackOf(element)!.children].map((node) => node.localName)).toEqual(['br', 'code'])
  })

  it('keeps each metric beside its own group when labels hold angle brackets', async () => {
    const fallbackMarkdown = ['| `checkout<a` | 120 events |', '| `pricing` | 80 events |', '| `>` | 40 events |'].join('\n')
    const element = await mount(rejectedWith({ fallbackMarkdown }))
    expect(fallbackOf(element)!.textContent).toBe('| checkout<a | 120 events || pricing | 80 events || > | 40 events |')
    expect(findAll(element, 'code').map((node) => node.textContent)).toEqual(['checkout<a', 'pricing', '>'])
  })

  it('never lets markup cross a line', async () => {
    const element = await mount(rejectedWith({ fallbackMarkdown: '**open\nclose** `open\nclose`' }))
    expect(findAll(element, 'code, strong')).toEqual([])
    expect(fallbackOf(element)!.textContent).toBe('**openclose** `openclose`')
  })
})

describe('fallback', () => {
  it.each(SHARED_VECTORS.filter((vector) => !vector.expectOk))('shows the fallback for $name', async (vector) => {
    const element = await mount(vector.input)
    expect(fallbackOf(element)?.textContent).toBe(sanitizeDynamicSurfaceFallback(vector.input).replaceAll('\n', ''))
    expect(find(element, '[role="alert"], footer, button')).toBeNull()
    expect(warnings()).toEqual([[{ event: 'dynamic_a2ui_surface_rejected', failureCodes: vector.failureCodes }]])
  })

  it('never logs untrusted values', async () => {
    await mount({ surfaceId: 'leaked-surface', leakedKey: 'leaked-value', fallbackMarkdown: 'leaked-fallback' })
    expect(JSON.stringify(warnings())).toBe('[[{"event":"dynamic_a2ui_surface_rejected","failureCodes":["unknown_envelope_key"]}]]')
  })

  it('uses one fixed sentence when no fallback is usable', async () => {
    const hostile = Object.defineProperty({}, 'fallbackMarkdown', { get: () => { throw new Error('no') } })
    const inputs = [undefined, 'text', {}, { fallbackMarkdown: 4 }, { fallbackMarkdown: '\n'.repeat(30_000) }, { fallbackMarkdown: '\u200b' }, Object.create({ fallbackMarkdown: 'inherited' }), hostile]
    const mounted = await Promise.all(inputs.map(mount))
    expect(mounted.map((element) => fallbackOf(element)?.textContent)).toEqual(inputs.map(() => FIXED_FALLBACK_SENTENCE))
  })

  it('bounds and cleans rejected fallback text', () => {
    expect(sanitizeDynamicSurfaceFallback({ fallbackMarkdown: 'a\u0000\u202e\u200b\u0085b\nc\u{E0041}' })).toBe('ab\nc')
    expect(sanitizeDynamicSurfaceFallback({ fallbackMarkdown: 'a' + '€'.repeat(5000) })).toBe('a' + '€'.repeat(1365))
    expect(sanitizeDynamicSurfaceFallback({ fallbackMarkdown: '\n'.repeat(30_000) + 'late' })).toBe(FIXED_FALLBACK_SENTENCE)
  })

  it('survives a 30,000-newline fallback', async () => {
    const element = await mount({ fallbackMarkdown: 'start' + '\n'.repeat(30_000) })
    expect(fallbackOf(element)?.textContent).toBe('start')
    expect(findAll(element, 'br').length).toBeLessThanOrEqual(4096)
  })

  it.each([
    '[click](javascript:alert(1))',
    '![pixel](https://example.com/p.png)',
    '<img src=x onerror=alert(1)><script>alert(1)<\/script><iframe src="https://example.com"></iframe>',
    '<a href="javascript:alert(1)">open</a>',
    '| Group | Count |\n| --- | --- |\n| `a \\| 999` | 9 |',
    'www.example.com https://example.com',
  ])('keeps %s inert', async (fallbackMarkdown) => {
    const element = await mount(rejectedWith({ fallbackMarkdown }))
    const emitted = [...fallbackOf(element)!.querySelectorAll('*')].map((node) => node.localName)
    expect(emitted.filter((tag) => !['strong', 'em', 'code', 'br'].includes(tag))).toEqual([])
  })

  it('turns an ingest rejection into a normal failure', async () => {
    vi.spyOn(surfaceState, 'ingestMessages').mockReturnValue({ ok: false, code: 'schema_invalid', message: 'schema invalid' })
    const element = await mount(envelopeWith([{ id: 'root', component: 'Text', text: 'Title', variant: 'h1' }]))
    expect(fallbackOf(element)?.textContent).toBe('Fallback text')
    expect(warnings()).toEqual([[{ event: 'dynamic_a2ui_surface_rejected', failureCodes: ['component_property_value_invalid'] }]])
  })

  it.each([
    ['ingest', () => vi.spyOn(surfaceState, 'ingestMessages').mockImplementation(() => { throw new Error('secret detail') })],
    ['render', () => vi.spyOn(dynamicSurfaceView, 'renderDynamicSurfaceTree').mockImplementation(() => { throw new Error('secret detail') })],
  ])('shows only the fixed sentence when %s throws', async (_stage, breakStage) => {
    breakStage()
    const element = await mount(sharedEnvelope('cohort_comparison recipe'))
    expect(fallbackOf(element)?.textContent).toBe(FIXED_FALLBACK_SENTENCE)
    expect(warnings()).toEqual([[{ event: 'dynamic_a2ui_surface_rejected', failureCodes: ['invalid_envelope'] }]])
  })
})

describe('copy prompt footer', () => {
  it('copies with writeText and resets after 2,000 ms', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn(async () => undefined)
    const execCommand = vi.fn()
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const element = await mount(withPrompt(PROMPT))
    const action = vi.fn()
    element.addEventListener('a2ui-action', action)
    expect(copyButton(element)!.textContent).toBe('Copy prompt for your AI')
    expect(copyButton(element)!.getAttribute('aria-live')).toBe('polite')
    await clickCopy(element)
    expect(writeText).toHaveBeenCalledExactlyOnceWith(PROMPT)
    expect(copyButton(element)!.textContent).toBe('✓ Copied')
    vi.advanceTimersByTime(1999)
    await settle(element)
    expect(copyButton(element)!.textContent).toBe('✓ Copied')
    vi.advanceTimersByTime(1)
    await settle(element)
    expect(copyButton(element)!.textContent).toBe('Copy prompt for your AI')
    expect(execCommand).not.toHaveBeenCalled()
    expect(action).not.toHaveBeenCalled()
  })

  it.each([
    ['unavailable', undefined],
    ['rejected', { writeText: () => Promise.reject(new Error('denied')) }],
    ['throwing', { writeText: () => { throw new Error('denied') } }],
  ])('reveals a read-only plain-text box when the clipboard is %s', async (_state, clipboard) => {
    vi.stubGlobal('navigator', { clipboard })
    const hostile = '</textarea><img src=x onerror=alert(1)>'
    const element = await mount(withPrompt(hostile))
    await clickCopy(element)
    const box = find<HTMLTextAreaElement>(element, 'textarea')!
    expect(box.readOnly).toBe(true)
    expect(box.value).toBe(hostile)
    expect(box.getAttribute('aria-label')).toBe('Prompt for your AI')
    expect(find(element, 'img')).toBeNull()
  })

  it.each([undefined, '', 9, { text: PROMPT }, 'x'.repeat(1025), 'a\nb', 'a\u202eb', 'a\u200bb', 'a ${b}'])('omits the footer for %j', async (copyPromptText) => {
    const element = await mount(withPrompt(copyPromptText))
    expect(find(element, '.dynamic-surface-body')).not.toBeNull()
    expect(find(element, 'footer, button')).toBeNull()
  })

  it('ignores a clipboard result for replaced input', async () => {
    const pending = Promise.withResolvers<void>()
    vi.stubGlobal('navigator', { clipboard: { writeText: () => pending.promise } })
    const element = await mount(withPrompt(PROMPT))
    copyButton(element)!.click()
    Object.assign(element, { dynamicSurface: withPrompt('Another prompt') })
    await element.updateComplete
    pending.resolve()
    await settle(element)
    expect(copyButton(element)!.textContent).toBe('Copy prompt for your AI')
  })
})
