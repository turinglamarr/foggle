/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { normalizeHostCardAction } from '../src/elements/hostAction.js'
import { sanitizePrompt, quoteIdentifier, fillPromptTemplate } from '../src/security/promptGuard.js'
import { queryToCardSlots } from '../src/cards/queryCardMap.js'
import { validateQueryRequest } from '../src/cards/queryValidate.js'
import { primitiveForQueryShape, surfaceIdForPrimitive } from '../src/cards/slotMapping.js'
import { suppressionNote } from '../src/elements/cardSlots.js'
import { validateA2uiMessages } from '../src/security/validateMessage.js'
import {
  AGRI_BREAKDOWN_MODEL,
  AGRI_FUNNEL_MODEL,
  AGRI_METRIC_MODEL,
  FACTORY_BREAKDOWN_MODEL,
  FACTORY_FUNNEL_MODEL,
  FACTORY_METRIC_MODEL,
  GOLF_BREAKDOWN_MODEL,
  GOLF_FUNNEL_MODEL,
  GOLF_METRIC_MODEL,
  WEB_COPY_MARKERS,
} from '../src/cards/domainModels.js'
import type { FoggleConformanceCard } from '../src/elements/conformanceCard.js'
import type { FoggleHighlightsCard } from '../src/elements/highlightsCard.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')

afterEach(() => {
  document.body.replaceChildren()
})

function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), 'utf8')) as unknown
}

async function mountCard<T extends HTMLElement>(
  tag: string,
  model: Readonly<Record<string, unknown>>,
): Promise<T> {
  const card = document.createElement(tag) as T & { dataModel: Readonly<Record<string, unknown>>; updateComplete: Promise<boolean> }
  card.dataModel = model
  document.body.append(card)
  await card.updateComplete
  return card
}

function webCopyHits(text: string): readonly string[] {
  return WEB_COPY_MARKERS.filter((marker) => text.includes(marker))
}

describe('A2UI v1.0 domain payloads', () => {
  it('accepts golf, factory, and agriculture prototype payloads', () => {
    expect(validateA2uiMessages(readFixture('golf-putting-greens.json')).ok).toBe(true)
    expect(validateA2uiMessages(readFixture('factory-shift2-stalls.json')).ok).toBe(true)
    expect(validateA2uiMessages(readFixture('agri-missed-irrigation.json')).ok).toBe(true)
  })

  it('renders golf putting-greens drop-off without Product Web copy', async () => {
    const metric = await mountCard<FoggleConformanceCard>('foggle-conformance-card', GOLF_METRIC_MODEL)
    const breakdown = await mountCard<FoggleHighlightsCard>('foggle-highlights-card', GOLF_BREAKDOWN_MODEL)
    const funnel = await mountCard<FogglePathCard>('foggle-path-card', GOLF_FUNNEL_MODEL)
    const text = `${metric.shadowRoot?.textContent ?? ''}${breakdown.shadowRoot?.textContent ?? ''}${funnel.shadowRoot?.textContent ?? ''}`
    expect(text).toContain('Putting greens drop-off')
    expect(text).toContain('Hole funnel, share of holes started')
    expect(text).toContain('Where do players skip reading the green?')
    expect(text).toContain('Groups under 5 excluded for privacy')
    expect(webCopyHits(text)).toEqual([])
    expect(metric.shadowRoot?.querySelectorAll('[style]').length).toBe(0)
    expect(funnel.shadowRoot?.querySelectorAll('[style]').length).toBe(0)
  })

  it('renders factory shift-2 stall breakdown without Product Web copy', async () => {
    const metric = await mountCard<FoggleConformanceCard>('foggle-conformance-card', FACTORY_METRIC_MODEL)
    const breakdown = await mountCard<FoggleHighlightsCard>('foggle-highlights-card', FACTORY_BREAKDOWN_MODEL)
    const funnel = await mountCard<FogglePathCard>('foggle-path-card', FACTORY_FUNNEL_MODEL)
    const text = `${metric.shadowRoot?.textContent ?? ''}${breakdown.shadowRoot?.textContent ?? ''}${funnel.shadowRoot?.textContent ?? ''}`
    expect(text).toContain('Shift 2 stall breakdown')
    expect(text).toContain('Station 3 weld')
    expect(text).not.toContain('Groups under 5 excluded for privacy')
    expect(webCopyHits(text)).toEqual([])
  })

  it('renders agriculture missed-irrigation summary without Product Web copy', async () => {
    const metric = await mountCard<FoggleConformanceCard>('foggle-conformance-card', AGRI_METRIC_MODEL)
    const breakdown = await mountCard<FoggleHighlightsCard>('foggle-highlights-card', AGRI_BREAKDOWN_MODEL)
    const funnel = await mountCard<FogglePathCard>('foggle-path-card', AGRI_FUNNEL_MODEL)
    const text = `${metric.shadowRoot?.textContent ?? ''}${breakdown.shadowRoot?.textContent ?? ''}${funnel.shadowRoot?.textContent ?? ''}`
    expect(text).toContain('Missed irrigation summary')
    expect(text).toContain('Zone D vineyard rows 21-40')
    expect(text).toContain('Valve path for zone D')
    expect(webCopyHits(text)).toEqual([])
  })
})

describe('send_prompt guard and host normalizer', () => {
  it('strips control characters and rejects oversized prompts', () => {
    expect(sanitizePrompt('Show zone D\u0000 moisture')).toBe('Show zone D moisture')
    expect(sanitizePrompt('bad\u202Eprompt')).toBe('badprompt')
    expect(sanitizePrompt('x'.repeat(201))).toBeUndefined()
    expect(quoteIdentifier('club_speed_mph')).toBe('"club_speed_mph"')
  })

  it('drops send_prompt when the card prompt fails the guard', async () => {
    const received: FoggleActionDetail[] = []
    document.body.addEventListener('foggle-action', (event) => {
      received.push((event as CustomEvent<FoggleActionDetail>).detail)
    })
    const card = await mountCard<FogglePathCard>('foggle-path-card', {
      ...GOLF_FUNNEL_MODEL,
      suggestedPrompts: ['ok prompt', 'x'.repeat(201)],
    })
    const pills = [...(card.shadowRoot?.querySelectorAll<HTMLButtonElement>('.pill-btn') ?? [])]
    pills.forEach((pill) => pill.click())
    expect(received).toHaveLength(1)
    expect(received[0]?.payload).toEqual({ prompt: 'ok prompt' })
  })

  it('maps foggle-action and a2ui-action send_prompt to one HostCardAction', () => {
    const foggle = new CustomEvent('foggle-action', {
      detail: { surfaceId: 's1', actionId: 'send_prompt', payload: { prompt: 'Show drop-off' } },
    })
    const a2ui = new CustomEvent('a2ui-action', {
      detail: {
        version: '1.0',
        action: {
          name: 'send_prompt',
          surfaceId: 's1',
          context: { prompt: 'Show drop-off' },
        },
      },
    })
    expect(normalizeHostCardAction(foggle)).toEqual({
      surfaceId: 's1',
      actionId: 'send_prompt',
      payload: { prompt: 'Show drop-off' },
      source: 'foggle-action',
    })
    expect(normalizeHostCardAction(a2ui)).toEqual({
      surfaceId: 's1',
      actionId: 'send_prompt',
      payload: { prompt: 'Show drop-off' },
      source: 'a2ui-action',
    })
  })

  it('fails closed on oversized, control-only, and non-string send_prompt payloads', () => {
    const cases = [
      { prompt: 'x'.repeat(201) },
      { prompt: '\u0000\u202E' },
      { prompt: 12 },
    ] as const
    cases.forEach((payload) => {
      const foggle = new CustomEvent('foggle-action', {
        detail: { surfaceId: 's1', actionId: 'send_prompt', payload },
      })
      const a2ui = new CustomEvent('a2ui-action', {
        detail: {
          version: '1.0',
          action: { name: 'send_prompt', surfaceId: 's1', context: payload },
        },
      })
      expect(normalizeHostCardAction(foggle)).toBeUndefined()
      expect(normalizeHostCardAction(a2ui)).toBeUndefined()
    })
  })

  it('ignores inherited prompt slots and non-string slot values', () => {
    const slots = Object.create({ station: 'inherited' }) as Record<string, string>
    slots.ok = 'ST6'
    expect(fillPromptTemplate('Check {station}', slots)).toBe('Check {station}')
    expect(fillPromptTemplate('Check {ok}', { ok: 12 as unknown as string })).toBe('Check {ok}')
  })

  it('maps query shapes onto primitives and surface ids', () => {
    expect(primitiveForQueryShape({ template: 'aggregate', groupBy: [] })).toBe('metric_summary')
    expect(primitiveForQueryShape({ template: 'aggregate', groupBy: ['zone'] })).toBe('breakdown')
    expect(primitiveForQueryShape({ template: 'funnel' })).toBe('funnel')
    expect(primitiveForQueryShape({ source: 'pending' })).toBe('property_approval')
    expect(surfaceIdForPrimitive('funnel', 'acme')).toBe('foggle_funnel_acme')
    expect(suppressionNote('person', 2)).toBe('Groups under 5 excluded for privacy')
    expect(suppressionNote('device', 2)).toBeUndefined()
  })

  it('maps a non-fixture projectId from catalog descriptions and quoted identifiers', () => {
    const mapped = queryToCardSlots({
      projectConfig: { projectId: 'proj_acme_mill', actorKind: 'device', propertyAllowlist: ['bay'] },
      request: {
        projectId: 'proj_acme_mill',
        template: 'aggregate',
        event: 'mill.jammed',
        groupBy: ['bay'],
      },
      response: {
        rows: [
          { group: ['B2'], measures: { count: 9 } },
          { group: ['B1'], measures: { count: 4 } },
        ],
        suppressedGroups: 0,
        actorKind: 'device',
      },
      catalog: {
        events: [{ name: 'mill.jammed', description: 'mill jammed during a shift' }],
        properties: [{ key: 'bay', description: 'mill bay' }],
      },
    })
    expect(mapped.surfaceId).toBe('foggle_breakdown_proj_acme_mill')
    expect(mapped.preset).toBeUndefined()
    expect(mapped.model?.title).toBe('mill jammed during a shift by mill bay')
    expect(mapped.model?.items).toEqual([
      { label: '"B2"', valueLabel: '9', barPct: 100 },
      { label: '"B1"', valueLabel: '4', barPct: 44 },
    ])
  })

  it('rejects NaN dates, the non-spec in operator, and identity filter keys', () => {
    expect(
      validateQueryRequest(
        { projectId: 'proj_golf', from: 'not-a-date', to: '2026-12-25', template: 'aggregate' },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_window' })
    expect(
      validateQueryRequest(
        {
          projectId: 'proj_golf',
          from: '2026-12-19',
          to: '2026-12-25',
          template: 'aggregate',
          filters: [{ key: 'strokes', operator: 'in', value: [1, 2] }],
        },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_op' })
    expect(
      validateQueryRequest(
        {
          projectId: 'proj_golf',
          from: '2026-12-19',
          to: '2026-12-25',
          template: 'aggregate',
          filters: [{ key: 'user', operator: 'eq', value: 'u1' }],
        },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'identity_or_internal_column' })
  })
})
