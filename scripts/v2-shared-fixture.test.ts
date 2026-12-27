import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sanitizeProperties, validateEventV2, type FoggleEventV2 } from '@foggle/core'
import { toWebEventView } from '@foggle/web'
import {
  fillPromptTemplate,
  normalizeHostCardAction,
  queryToCardSlots,
  resolveBuiltinKey,
  sanitizePrompt,
  validateCatalogDescription,
  validateQueryRequest,
} from '@foggle/a2ui-cards'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'v2-shared-fixture.json')
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as SharedFixture

interface SharedFixture {
  readonly $meta: {
    readonly projects: Readonly<Record<string, { readonly projectId: string; readonly propertyAllowlist: readonly string[] }>>
  }
  readonly ingest: {
    readonly validV2: ReadonlyArray<ValidCase>
    readonly dualAcceptV1: ReadonlyArray<{ readonly id: string; readonly input: { readonly v: number } }>
    readonly invalidV2: ReadonlyArray<InvalidCase>
  }
  readonly catalog: {
    readonly getCatalog: {
      readonly cases: ReadonlyArray<{
        readonly id: string
        readonly request?: { readonly description?: string }
        readonly expected?: {
          readonly accepted?: boolean
          readonly utf8Bytes?: number
          readonly http?: number
          readonly reason?: string
        }
        readonly response?: {
          readonly body?: {
            readonly events?: ReadonlyArray<{ readonly name: string; readonly description?: string }>
            readonly propertyAllowlist?: ReadonlyArray<{ readonly key: string; readonly description?: string }>
          }
        }
        readonly asserts?: readonly string[]
      }>
    }
    readonly pendingProperties: {
      readonly cases: ReadonlyArray<{
        readonly id: string
        readonly caller: string
        readonly response: {
          readonly status: number
          readonly body: {
            readonly code?: string
            readonly pendingProperties?: ReadonlyArray<{
              readonly key: string
              readonly inferredType: string
              readonly firstSeen: string
              readonly seenCount: number
              readonly suggestedDescription?: string
            }>
            readonly pendingTruncated?: boolean
          }
        }
      }>
    }
  }
  readonly queryToCardSlots: {
    readonly cases: ReadonlyArray<QueryCase>
    readonly negative: ReadonlyArray<NegativeCase>
    readonly builtinResolution: {
      readonly enum: readonly string[]
      readonly mapping: Readonly<Record<string, string>>
    }
    readonly sendPromptGuard: ReadonlyArray<PromptCase>
    readonly actionNormalizer: ReadonlyArray<ActionCase>
  }
}

interface ValidCase {
  readonly id: string
  readonly domain: string
  readonly input: FoggleEventV2
  readonly expected: { readonly outcome: string; readonly stampedEventV2: FoggleEventV2 }
}

interface InvalidCase {
  readonly id: string
  readonly input: unknown
  readonly expected: {
    readonly outcome?: string
    readonly reason?: string
    readonly stampedEventV2?: { readonly properties?: Record<string, unknown> }
    readonly accepted?: number
    readonly rejected?: number
    readonly http?: number
  }
}

interface QueryCase {
  readonly id: string
  readonly projectConfig?: { readonly projectId: string }
  readonly request?: unknown
  readonly response?: unknown
  readonly card: Readonly<Record<string, unknown>>
}

interface NegativeCase {
  readonly id: string
  readonly request: {
    readonly projectId?: string
    readonly from?: string
    readonly to?: string
    readonly template?: string
    readonly groupBy?: readonly string[]
    readonly filters?: ReadonlyArray<{ readonly key?: string; readonly operator?: string }>
    readonly events?: readonly string[]
  }
  readonly caller?: string
  readonly response?: { readonly status: number; readonly body: { readonly code: string; readonly reason?: string } }
  readonly expected?: string
}

interface PromptCase {
  readonly id: string
  readonly input?: string
  readonly template?: string
  readonly slotValue?: string
  readonly expected: {
    readonly prompt?: string
    readonly utf8Bytes?: number
    readonly maxUtf8Bytes?: number
    readonly action?: string
  }
}

interface ActionCase {
  readonly id: string
  readonly event: string
  readonly detail: unknown
  readonly expected: {
    readonly surfaceId: string
    readonly actionId: string
    readonly payload: Readonly<Record<string, unknown>>
    readonly source: string
  }
}

function golfCatalog(): {
  readonly events: ReadonlyArray<{ readonly name: string; readonly description?: string }>
  readonly properties: ReadonlyArray<{ readonly key: string; readonly description?: string }>
} {
  const golf = fixture.catalog.getCatalog.cases.find((entry) => entry.id === 'catalog-golf')
  return {
    events: golf?.response?.body?.events ?? [],
    properties: golf?.response?.body?.propertyAllowlist ?? [],
  }
}

function allowlistFor(projectId: string | undefined): readonly string[] {
  const project = Object.values(fixture.$meta.projects).find((entry) => entry.projectId === projectId)
  return project?.propertyAllowlist ?? []
}

function asEvent(input: unknown): FoggleEventV2 {
  return input as FoggleEventV2
}

function clientAccepts(input: unknown): boolean {
  if (input === null || typeof input !== 'object') return false
  return validateEventV2(asEvent(input)).length === 0
}

function promptResult(entry: PromptCase): string | undefined {
  if (entry.template !== undefined && entry.slotValue !== undefined) {
    return fillPromptTemplate(entry.template, { station: entry.slotValue })
  }
  return sanitizePrompt(entry.input)
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

describe('v2 shared fixture contract', () => {
  it('accepts every valid v2 envelope and keeps client properties', () => {
    fixture.ingest.validV2.forEach((entry) => {
      expect(entry.expected.outcome, entry.id).toBe('accepted')
      expect(validateEventV2(entry.input), entry.id).toEqual([])
      expect(sanitizeProperties(entry.input.properties), entry.id).toEqual(entry.input.properties)
    })
  })

  it('maps Product Web v2 envelopes onto web views', () => {
    fixture.ingest.validV2
      .filter((entry) => entry.domain === 'product_web')
      .forEach((entry) => {
        const view = toWebEventView(entry.input)
        expect(view.event, entry.id).toBe(entry.input.event)
        expect(view.kind, entry.id).toBe(entry.input.event.slice(1))
        expect(view.route, entry.id).toBe(entry.input.properties?.route)
      })
  })

  it('keeps Unit 3 client on v2 envelopes', () => {
    fixture.ingest.dualAcceptV1.forEach((entry) => {
      expect(entry.input.v, entry.id).toBe(1)
      expect(clientAccepts(entry.input), entry.id).toBe(false)
    })
  })

  it('matches invalid v2 client envelope outcomes', () => {
    fixture.ingest.invalidV2.forEach((entry) => {
      if (entry.id.startsWith('batch-')) {
        const events = (entry.input as { events: unknown[] }).events
        const accepted = events.filter((event) => clientAccepts(event)).length
        expect(accepted, entry.id).toBe(entry.expected.accepted ?? 0)
        expect(events.length - accepted, entry.id).toBe(entry.expected.rejected ?? events.length)
        return
      }
      if (entry.id.startsWith('allowlist-') || entry.id.startsWith('storeUser-')) {
        expect(clientAccepts(entry.input), entry.id).toBe(true)
        return
      }
      if (entry.expected.outcome === 'rejected') {
        expect(clientAccepts(entry.input), entry.id).toBe(false)
        return
      }
      const event = asEvent(entry.input)
      expect(validateEventV2(event), entry.id).toEqual([])
      expect(sanitizeProperties(event.properties), entry.id).toEqual(entry.expected.stampedEventV2?.properties)
    })
  })

  it('maps every queryToCardSlots case from query shape and catalog labels', () => {
    fixture.queryToCardSlots.cases.forEach((entry) => {
      const mapped = queryToCardSlots({
        projectConfig: entry.projectConfig,
        request: entry.request as never,
        response: entry.response as never,
        catalog: golfCatalog(),
      })
      expect(mapped.primitive, entry.id).toBe(entry.card.primitive)
      expect(mapped.element, entry.id).toBe(entry.card.element)
      if (entry.card.primitive === 'entitlement') {
        expect(mapped.source, entry.id).toBe(entry.card.source)
        return
      }
      expect(mapped.surfaceId, entry.id).toBe(entry.card.surfaceId)
      if (entry.card.preset === 'product_web') expect(mapped.preset, entry.id).toBe('product-web')
      const expectedModel = entry.card.model as
        | {
            readonly items?: ReadonlyArray<{ readonly valueLabel?: string; readonly barPct?: number; readonly sparkPoints?: readonly number[] }>
            readonly steps?: ReadonlyArray<{ readonly percent?: number; readonly countLabel?: string }>
            readonly kpis?: ReadonlyArray<{ readonly value?: string; readonly label?: string }>
            readonly suppressedGroups?: number
            readonly actorKind?: string
          }
        | undefined
      const model = mapped.model as typeof expectedModel
      expect(model?.suppressedGroups, entry.id).toBe(expectedModel?.suppressedGroups)
      expect(model?.actorKind, entry.id).toBe(expectedModel?.actorKind)
      expect(model?.kpis, entry.id).toEqual(expectedModel?.kpis)
      expect(
        model?.items?.map((item) => ({ valueLabel: item.valueLabel, barPct: item.barPct, sparkPoints: item.sparkPoints })),
        entry.id,
      ).toEqual(
        expectedModel?.items?.map((item) => ({
          valueLabel: item.valueLabel,
          barPct: item.barPct,
          sparkPoints: item.sparkPoints,
        })),
      )
      expect(
        model?.steps?.map((step) => ({ percent: step.percent, countLabel: step.countLabel })),
        entry.id,
      ).toEqual(expectedModel?.steps?.map((step) => ({ percent: step.percent, countLabel: step.countLabel })))
      const labels = [
        ...(model?.items ?? []).map((item) => (item as { label?: string }).label),
        ...(model?.steps ?? []).map((step) => (step as { label?: string }).label),
      ].filter((label): label is string => typeof label === 'string')
      labels.forEach((label) => {
        const quoted = label.startsWith('"') && label.endsWith('"')
        const described = golfCatalog().events.some((event) => event.description === label)
        expect(quoted || described, `${entry.id} ${label}`).toBe(true)
      })
    })
  })

  it('rejects queryToCardSlots negative requests with the fixture reasons', () => {
    fixture.queryToCardSlots.negative.forEach((entry) => {
      const result = validateQueryRequest(entry.request, {
        allowlist: allowlistFor(entry.request.projectId),
        member: entry.caller === undefined,
      })
      if (entry.response === undefined) {
        expect(result.ok, entry.id).toBe(entry.id !== 'dollar-widget-on-golf-not-allowlisted')
        return
      }
      expect(result.ok, entry.id).toBe(false)
      if (result.ok) return
      expect(result.status, entry.id).toBe(entry.response.status)
      expect(result.code, entry.id).toBe(entry.response.body.code)
      expect(result.reason, entry.id).toBe(entry.response.body.reason)
    })
  })

  it('uses catalog-golf descriptions and keeps pending keys off the catalog', () => {
    const golf = fixture.catalog.getCatalog.cases.find((entry) => entry.id === 'catalog-golf')
    const keys = golf?.response?.body?.propertyAllowlist?.map((entry) => entry.key) ?? []
    expect(golf?.response?.body?.events?.some((event) => event.description === 'golfer started a round')).toBe(true)
    expect(keys.includes('hcp_band')).toBe(false)
    expect(keys.includes('green_speed')).toBe(false)
    fixture.catalog.getCatalog.cases.forEach((entry) => {
      expect(entry.id.startsWith('catalog-')).toBe(true)
    })
  })

  it('enforces catalog description byte and character cases from the fixture', () => {
    const cases = fixture.catalog.getCatalog.cases.filter((entry) => entry.id.startsWith('catalog-description-'))
    expect(cases.map((entry) => entry.id)).toEqual([
      'catalog-description-160-bytes-valid',
      'catalog-description-161-bytes',
      'catalog-description-non-ascii',
      'catalog-description-markdown-link',
      'catalog-description-newline',
    ])
    expect(cases[0]?.request?.description).toBe('a'.repeat(160))
    expect(cases[1]?.request?.description).toBe('a'.repeat(161))
    expect(cases[2]?.request?.description).toBe('é'.repeat(80))
    cases.forEach((entry) => {
      const result = validateCatalogDescription(entry.request?.description)
      if (entry.expected?.accepted === true) {
        expect(result, entry.id).toEqual({ ok: true, utf8Bytes: entry.expected.utf8Bytes })
        return
      }
      expect(result.ok, entry.id).toBe(false)
      if (result.ok) return
      expect(result.reason, entry.id).toBe(entry.expected?.reason)
    })
  })

  it('maps owner pending properties onto the approval card and keeps member reads forbidden', () => {
    const owner = fixture.catalog.pendingProperties.cases.find((entry) => entry.id === 'pending-golf-owner')
    const mapped = queryToCardSlots({
      source: 'pending',
      projectConfig: { projectId: fixture.$meta.projects.golf?.projectId },
      pending: owner?.response.body,
      catalog: golfCatalog(),
    })
    expect(mapped.element).toBe('foggle-property-approval-card')
    expect(mapped.surfaceId).toBe('foggle_property_approval_proj_golf')
    expect(mapped.model?.pending).toEqual([
      {
        key: 'hcp_band',
        label: 'Hcp band',
        inferredType: 'string',
        seenCount: 412,
        suggestedDescription: 'hcp band',
      },
      {
        key: 'green_speed',
        label: 'Green speed',
        inferredType: 'string',
        seenCount: 37,
        suggestedDescription: 'green speed',
      },
    ])
    fixture.catalog.pendingProperties.cases
      .filter((entry) => entry.caller !== 'owner')
      .forEach((entry) => {
        expect(entry.response.status, entry.id).toBe(403)
        expect(entry.response.body.code, entry.id).toBe('owner_required')
      })
  })

  it('resolves builtin query keys from the fixture enum', () => {
    fixture.queryToCardSlots.builtinResolution.enum.forEach((key) => {
      expect(resolveBuiltinKey(key), key).toBe(fixture.queryToCardSlots.builtinResolution.mapping[key])
    })
  })

  it('enforces send_prompt guard cases', () => {
    fixture.queryToCardSlots.sendPromptGuard.forEach((entry) => {
      const prompt = promptResult(entry)
      if (entry.expected.prompt !== undefined) {
        expect(prompt, entry.id).toBe(entry.expected.prompt)
        return
      }
      if (entry.expected.maxUtf8Bytes !== undefined) {
        expect(utf8Bytes(entry.input ?? ''), entry.id).toBe(entry.expected.utf8Bytes)
        expect(prompt === undefined || utf8Bytes(prompt) <= entry.expected.maxUtf8Bytes, entry.id).toBe(true)
        return
      }
      expect(prompt, entry.id).toContain('"')
      expect(prompt?.includes(entry.slotValue ?? '___'), entry.id).toBe(false)
    })
  })

  it('normalizes foggle-action and a2ui-action to the same host action', () => {
    fixture.queryToCardSlots.actionNormalizer.forEach((entry) => {
      const normalized = normalizeHostCardAction(new CustomEvent(entry.event, { detail: entry.detail }))
      expect(normalized, entry.id).toEqual(entry.expected)
    })
  })
})
