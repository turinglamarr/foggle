/**
 * @vitest-environment happy-dom
 */
import { Ajv2020 } from 'ajv/dist/2020.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependencyImpactCardTag, FoggleDependencyImpactCard } from '../src/entries/dependencyImpact.js'
import { FoggleCardBase } from '../src/elements/cardBase.js'
import type { FoggleActionDetail, FoggleCardState } from '../src/elements/cardModel.js'
import { deriveDependencyMonogram } from '../src/elements/dependencyImpactMarks.js'
import { parseDependencyImpactModel } from '../src/elements/dependencyImpactModel.js'
import { normalizeHostCardAction } from '../src/elements/hostAction.js'
import samples from './fixtures/dependencyImpactSamples.json'
import schema from './fixtures/dependencyImpactSchema.json'

type Model = Record<string, unknown>
const validateSchema = new Ajv2020().compile(schema)

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mount(model: Model, state: FoggleCardState = 'populated') {
  const card = document.createElement(dependencyImpactCardTag) as FoggleDependencyImpactCard
  Object.assign(card, { dataModel: model, state })
  document.body.append(card)
  await card.updateComplete
  const root = card.shadowRoot!
  const find = (name: string) => root.querySelector(`.dependency-impact-${name}`)
  const findAll = (name: string) => [...root.querySelectorAll(`.dependency-impact-${name}`)]
  const textOf = (name: string) => find(name)?.textContent?.replace(/\s+/g, ' ').trim()
  return { card, root, find, findAll, textOf }
}

const withCause = (change: Model) => ({ ...samples.plaid, upstreamCause: { ...samples.plaid.upstreamCause, ...change } })
const withFlow = (change: Model) => ({ ...samples.plaid, downstreamUserFlowImpacts: [{ ...samples.plaid.downstreamUserFlowImpacts[0], ...change }] })

describe('rendering', () => {
  it('registers a FoggleCardBase card and renders every zone', async () => {
    const view = await mount(samples.plaid)
    expect(view.card).toBeInstanceOf(FoggleCardBase)
    expect(view.find('card')?.getAttribute('aria-label')).toBe('Dependency impact. Plaid Identity API 503 Service Unavailable. 3 downstream flows affected.')
    expect(view.textOf('started')).toBe('Started 14m ago')
    expect(view.find('live-dot')).not.toBeNull()
    expect(view.textOf('service-name')).toBe('Plaid Identity API')
    expect(view.textOf('status-badge')).toBe('503 Service Unavailable')
    expect(view.findAll('telemetry-value').map((node) => node.textContent)).toEqual(['38.4%', '412', '4.8s+6.2x'])
    expect(view.findAll('severity').map((node) => node.textContent)).toEqual(['Critical', 'High', 'Elevated'])
    expect(view.findAll('severity-marker')).toHaveLength(3)
    expect(view.textOf('row-detail')).toBe('−41% completion · 186 users blocked')
  })

  it('compacts two status codes and keeps phrases for screen readers', async () => {
    const view = await mount(samples.stripe)
    expect(view.findAll('status-code').map((node) => node.textContent)).toEqual(['503', '429'])
    expect(view.find('visually-hidden')?.textContent?.trim()).toBe('Service Unavailable and Too Many Requests')
  })

  it('draws bars with SVG rect widths capped at 100%', async () => {
    const view = await mount(samples.plaid)
    expect(view.findAll('bar-fill').map((node) => [node.tagName.toLowerCase(), node.getAttribute('width')])).toEqual([['rect', '82%'], ['rect', '58%'], ['rect', '36%']])
    expect(view.find('bar')?.getAttribute('aria-hidden')).toBe('true')
    expect((await mount(withFlow({ changePercent: -90 }))).find('bar-fill')?.getAttribute('width')).toBe('100%')
  })

  it('omits suppressed fields and has no buttons in message states', async () => {
    const sparse = await mount({ cardType: 'dependency_impact', state: 'ready', suppressedFlowCount: 2, downstreamUserFlowImpacts: [], upstreamCause: { dependencyServiceName: 'api.example.com:8443', isOutageOngoing: false, errorRatePercent: 12, failedCallCount: 1200, p95LatencySeconds: 0.04 } })
    expect(['status-badge', 'started', 'telemetry-delta', 'downstream', 'send-to-agent-button'].map((name) => sparse.find(name))).toEqual([null, null, null, null, null])
    expect(sparse.findAll('telemetry-value').map((node) => node.textContent)).toEqual(['12%', '1,200', '0.04s'])
    expect((await mount(withCause({ isOutageOngoing: false, outageStartedMinutesAgo: 180 }))).textOf('started')).toBe('Started 3h ago')
    expect((await mount({ cardType: 'dependency_impact', state: 'suppressed', fallbackText: 'x' })).root.textContent).toContain('No dependency impact to show')
    expect((await mount({}, 'loading')).root.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect((await mount({}, 'error')).root.querySelector('[role="alert"]')).not.toBeNull()
  })
})

describe('marks', () => {
  it.each([[samples.plaid, 'plaid', '0 0 28 29'], [samples.stripe, 'stripe', '0 0 24 24']])('renders curated mark %#', async (model, mark, viewBox) => {
    const view = await mount(model)
    expect(view.find('mark-tile')?.getAttribute('data-dependency-mark')).toBe(mark)
    expect(view.find('mark-tile')?.getAttribute('aria-hidden')).toBe('true')
    expect(view.find('mark-icon')?.getAttribute('viewBox')).toBe(viewBox)
    expect(view.find('mark-icon')?.querySelector('path')?.getAttribute('fill')).toBe('currentColor')
  })

  it('falls back to a monogram for unknown services and unknown identifiers', async () => {
    expect((await mount(samples.fallback)).textOf('mark-monogram')).toBe('BI')
    expect((await mount(withCause({ dependencyMarkIdentifier: 'toString' }))).textOf('mark-monogram')).toBe('PL')
    expect((await mount(withCause({ dependencyMarkIdentifier: 'stripe' }))).find('mark-tile')?.getAttribute('data-dependency-mark')).toBe('stripe')
  })

  it.each([['Billing Service', 'BI'], ['Ledger', 'LE'], ['X Payments', 'XP'], ['x', 'X'], ['b-2b hub', 'B2']])('derives %s as %s', (name, monogram) => {
    expect(deriveDependencyMonogram(name)).toBe(monogram)
  })
})

describe('send to agent action', () => {
  it('renders Send to agent instead of a copy control', async () => {
    const view = await mount(samples.plaid)
    expect(view.textOf('send-to-agent-button')).toBe('Send to agent')
    expect(view.root.textContent?.toLowerCase() ?? '').not.toContain('copy prompt')
    expect(view.root.querySelector('[data-manual-copy-panel], textarea')).toBeNull()
  })

  it('emits send_to_agent with focal fields only on a trusted click', async () => {
    const view = await mount({
      ...samples.plaid,
      projectId: 'proj_links_open',
      selectedTimeWindow: '30d',
      targetEventName: 'bank_link_failed',
      targetSurfaceHierarchy: 'onboarding/bank_link',
    })
    const listener = vi.fn<(event: Event) => void>()
    view.card.addEventListener('foggle-action', listener)
    const click = new MouseEvent('click', { bubbles: true, composed: true })
    Object.defineProperty(click, 'isTrusted', { value: true })
    ;(view.find('send-to-agent-button') as HTMLButtonElement).dispatchEvent(click)
    const detail = (listener.mock.calls[0]![0] as CustomEvent<FoggleActionDetail>).detail
    expect(detail).toEqual({
      surfaceId: 'foggle_surface',
      actionId: 'send_to_agent',
      payload: {
        projectId: 'proj_links_open',
        selectedTimeWindow: '30d',
        targetEventName: 'bank_link_failed',
        targetSurfaceHierarchy: 'onboarding/bank_link',
      },
    })
    expect(normalizeHostCardAction(listener.mock.calls[0]![0])?.actionId).toBe('send_to_agent')
  })

  it('ignores untrusted programmatic clicks', async () => {
    const view = await mount(samples.plaid)
    const listener = vi.fn<(event: Event) => void>()
    view.card.addEventListener('foggle-action', listener)
    ;(view.find('send-to-agent-button') as HTMLButtonElement).click()
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('schema conformance and security', () => {
  it.each(Object.values(samples))('accepts a conformant model unchanged', (model) => {
    expect(validateSchema(model)).toBe(true)
    expect(parseDependencyImpactModel(model)).toEqual(model)
  })

  it.each([
    withCause({ dependencyServiceName: '<img src=x onerror=alert(1)>', httpStatusCodes: [500, 502, 503, 999], errorRatePercent: 400, failedCallCount: -5 }),
    withCause({ dependencyServiceName: 'A'.repeat(500) }),
    withCause({ httpStatusCodes: [500, 502, 503], httpStatusLabel: '<b>bad</b>', errorRatePercent: 400, failedCallCount: -5, p95LatencySeconds: 1e9 }),
    { ...samples.plaid, downstreamUserFlowImpacts: Array.from({ length: 10 }, () => samples.plaid.downstreamUserFlowImpacts[0]), fixPromptForYourAi: 'x'.repeat(5000) },
    withFlow({ severityLevel: 'apocalyptic' }),
    withFlow({ changeMetricKind: 'revenue' }),
    withFlow({ changePercent: -5000, affectedActorCountLabel: '"quoted"' }),
    withFlow({ userFlowName: '[link](javascript:alert(1))' }),
  ])('reduces hostile model %# to the schema', async (model) => {
    expect(validateSchema(model)).toBe(false)
    const parsed = parseDependencyImpactModel(model)
    if (parsed !== undefined) expect(validateSchema(parsed)).toBe(true)
    const view = await mount(model)
    expect(view.root.querySelectorAll('[style], img, script, a, b').length).toBe(0)
  })

  it('rejects wrong types, inherited fields, and prototype pollution', async () => {
    expect(parseDependencyImpactModel({ ...samples.plaid, cardType: 'path' })).toBeUndefined()
    expect(parseDependencyImpactModel(withCause({ errorRatePercent: Number.NaN }))).toBeUndefined()
    expect(parseDependencyImpactModel(Object.create(samples.plaid))).toBeUndefined()
    const polluted = await mount(JSON.parse('{"__proto__":{"polluted":true},"cardType":"dependency_impact"}'))
    expect(polluted.find('upstream')).toBeNull()
  })
})
