/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { normalizeHostCardAction } from '../src/elements/hostAction.js'
import { queryToCardSlots } from '../src/cards/queryCardMap.js'
import { validateQueryRequest } from '../src/cards/queryValidate.js'
import { validateCatalogDescription } from '../src/security/propertyGuard.js'
import { FACTORY_APPROVAL_MODEL, GOLF_APPROVAL_MODEL, WEB_COPY_MARKERS } from '../src/cards/domainModels.js'
import type { FogglePropertyApprovalCard } from '../src/elements/propertyApprovalCard.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

afterEach(() => {
  document.body.replaceChildren()
})

async function mountApproval(model: Readonly<Record<string, unknown>>): Promise<FogglePropertyApprovalCard> {
  const card = document.createElement('foggle-property-approval-card') as FogglePropertyApprovalCard
  card.dataModel = model
  document.body.append(card)
  await card.updateComplete
  return card
}

function webCopyHits(text: string): readonly string[] {
  return WEB_COPY_MARKERS.filter((marker) => text.includes(marker))
}

function foggleEvent(actionId: string, payload: unknown, surfaceId = 'foggle_property_approval_proj_links'): CustomEvent {
  return new CustomEvent('foggle-action', { detail: { surfaceId, actionId, payload } })
}

function a2uiEvent(actionId: string, context: unknown, surfaceId = 'foggle_property_approval_proj_links'): CustomEvent {
  return new CustomEvent('a2ui-action', {
    detail: { version: '1.0', action: { name: actionId, surfaceId, context } },
  })
}

describe('property approval card', () => {
  it('registers the approval element with open Shadow DOM', () => {
    const element = document.createElement('foggle-property-approval-card')
    document.body.append(element)
    expect(element.shadowRoot?.mode).toBe('open')
  })

  it('renders golf pending fields without web-only copy', async () => {
    const card = await mountApproval(GOLF_APPROVAL_MODEL)
    const text = card.shadowRoot?.textContent ?? ''
    expect(text).toContain('Hcp band')
    expect(text).toContain('hcp_band')
    expect(text).toContain('Approve all (3)')
    expect(text).toContain('Approved fields apply to events received after approval.')
    expect(text).toContain('+ 1 more waiting')
    expect(webCopyHits(text)).toEqual([])
    expect(card.shadowRoot?.querySelectorAll('[style]').length).toBe(0)
    expect(card.shadowRoot?.querySelector('[aria-live="polite"]')).not.toBeNull()
  })

  it('renders factory pending fields with domain-neutral type labels', async () => {
    const card = await mountApproval(FACTORY_APPROVAL_MODEL)
    const text = card.shadowRoot?.textContent ?? ''
    expect(text).toContain('Torque nm')
    expect(text).toContain('Number')
    expect(text).toContain('Yes/No')
    expect(text).toContain('Approve all (2)')
    expect(webCopyHits(text)).toEqual([])
  })

  it('renders loading, empty, and error states', async () => {
    const loading = document.createElement('foggle-property-approval-card') as FogglePropertyApprovalCard
    loading.state = 'loading'
    loading.dataModel = GOLF_APPROVAL_MODEL
    document.body.append(loading)
    await loading.updateComplete
    expect(loading.shadowRoot?.querySelector('[aria-busy="true"]')).not.toBeNull()

    const empty = document.createElement('foggle-property-approval-card') as FogglePropertyApprovalCard
    empty.state = 'empty'
    document.body.append(empty)
    await empty.updateComplete
    expect(empty.shadowRoot?.textContent).toContain('No new fields waiting')

    const error = document.createElement('foggle-property-approval-card') as FogglePropertyApprovalCard
    error.state = 'error'
    document.body.append(error)
    await error.updateComplete
    expect(error.shadowRoot?.querySelector('[role="alert"]')).not.toBeNull()
    expect(error.shadowRoot?.textContent).toContain('Retry')
  })

  it('dispatches approve and ignore actions from row buttons', async () => {
    const received: FoggleActionDetail[] = []
    document.body.addEventListener('foggle-action', (event) => {
      received.push((event as CustomEvent<FoggleActionDetail>).detail)
    })
    const card = await mountApproval(FACTORY_APPROVAL_MODEL)
    card.surfaceId = 'foggle_property_approval_proj_mill'
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Approve Torque nm"]')?.click()
    await card.updateComplete
    expect(received[0]).toMatchObject({
      actionId: 'approve_property',
      payload: { key: 'torque_nm', description: 'fastener torque nm' },
    })
    expect(card.shadowRoot?.textContent).toContain('Approved')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Undo Torque nm"]')?.click()
    await card.updateComplete
    expect(received[1]?.actionId).toBe('undo_property_decision')
  })

  it('fails Approve all closed when one note is invalid and still lets Ignore succeed', async () => {
    const received: FoggleActionDetail[] = []
    document.body.addEventListener('foggle-action', (event) => {
      received.push((event as CustomEvent<FoggleActionDetail>).detail)
    })
    const card = await mountApproval(FACTORY_APPROVAL_MODEL)
    const note = card.shadowRoot?.querySelector<HTMLInputElement>('[aria-label="Optional note for Torque nm"]')
    if (note !== undefined && note !== null) {
      note.value = 'bad@note'
      note.dispatchEvent(new Event('input'))
    }
    await card.updateComplete
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Approve all 2 fields"]')?.click()
    await card.updateComplete
    expect(received).toEqual([])
    expect(card.shadowRoot?.textContent).toContain('Torque nm')
    expect(card.shadowRoot?.querySelector('[aria-live="polite"]')?.textContent).toContain('not allowed')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Approve Torque nm"]')?.click()
    await card.updateComplete
    expect(received).toEqual([])
    expect(card.shadowRoot?.querySelector('[aria-live="polite"]')?.textContent).toContain('not allowed')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Ignore Torque nm"]')?.click()
    await card.updateComplete
    expect(received[0]).toMatchObject({ actionId: 'ignore_property', payload: { key: 'torque_nm' } })
    expect(card.shadowRoot?.textContent).toContain('Ignored')
  })

  it('undoes every key from Approve all with one event per key', async () => {
    const received: FoggleActionDetail[] = []
    document.body.addEventListener('foggle-action', (event) => {
      received.push((event as CustomEvent<FoggleActionDetail>).detail)
    })
    const card = await mountApproval(FACTORY_APPROVAL_MODEL)
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Approve all 2 fields"]')?.click()
    await card.updateComplete
    expect(received[0]?.actionId).toBe('approve_all_properties')
    expect(card.shadowRoot?.textContent).toContain('Approved · Torque nm')
    expect(card.shadowRoot?.textContent).toContain('Approved · Cell ok')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Undo Torque nm"]')?.click()
    await card.updateComplete
    expect(received.slice(1).map((entry) => entry.payload)).toEqual([
      { key: 'torque_nm', previousDecision: 'approved' },
      { key: 'cell_ok', previousDecision: 'approved' },
    ])
    expect(card.shadowRoot?.textContent).toContain('Torque nm')
    expect(card.shadowRoot?.textContent).toContain('Cell ok')
    expect(card.shadowRoot?.querySelector('[aria-label="Approve Torque nm"]')).not.toBeNull()
  })

  it('falls back to a humanized key when a card label fails sanitizing', async () => {
    const card = await mountApproval({
      pending: [{ key: 'torque_nm', inferredType: 'number', seenCount: 2, label: 'bad@label' }],
    })
    expect(card.shadowRoot?.textContent).toContain('Torque nm')
    expect(card.shadowRoot?.textContent).not.toContain('bad@label')
  })

  it('uses a singular pending eyebrow when one field remains', async () => {
    const card = await mountApproval({
      pending: [{ key: 'torque_nm', inferredType: 'number', seenCount: 2, suggestedDescription: 'fastener torque nm' }],
    })
    expect(card.shadowRoot?.textContent).toContain('1 new field to review')
  })
})

describe('fail-closed host actions', () => {
  it('accepts valid approve payloads on both event types', () => {
    const payload = { key: 'hcp_band', description: 'golfer handicap band' }
    expect(normalizeHostCardAction(foggleEvent('approve_property', payload))).toEqual({
      surfaceId: 'foggle_property_approval_proj_links',
      actionId: 'approve_property',
      payload,
      source: 'foggle-action',
    })
    expect(normalizeHostCardAction(a2uiEvent('approve_property', payload))).toEqual({
      surfaceId: 'foggle_property_approval_proj_links',
      actionId: 'approve_property',
      payload,
      source: 'a2ui-action',
    })
  })

  it('drops malformed, control, oversized, and prototype-key payloads on both event types', () => {
    const cases = [
      { key: '' },
      { key: 'bad-key' },
      { key: 'hcp_band\u0000' },
      { key: 'a'.repeat(65) },
      { key: '__proto__' },
      { key: 'constructor' },
      { key: 'prototype' },
      { key: 'user' },
      { key: 12 },
      { key: 'hcp_band', description: 'bad\nnote' },
      { key: 'hcp_band', description: 'x'.repeat(161) },
      Object.assign(Object.create({ key: 'inherited' }), {}),
    ] as const
    cases.forEach((payload) => {
      expect(normalizeHostCardAction(foggleEvent('approve_property', payload))).toBeUndefined()
      expect(normalizeHostCardAction(a2uiEvent('approve_property', payload))).toBeUndefined()
      expect(normalizeHostCardAction(foggleEvent('ignore_property', payload))).toBeUndefined()
      expect(normalizeHostCardAction(a2uiEvent('ignore_property', payload))).toBeUndefined()
    })
  })

  it('drops unknown action ids and polluted payloads', () => {
    expect(normalizeHostCardAction(foggleEvent('drop_table', { key: 'hcp_band' }))).toBeUndefined()
    const polluted = JSON.parse('{"key":"hcp_band","__proto__":{"admin":true}}') as Record<string, unknown>
    expect(normalizeHostCardAction(foggleEvent('approve_property', polluted))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('approve_property', polluted))).toBeUndefined()
  })

  it('rejects non-object and prototype-polluted host payloads instead of treating them as empty', () => {
    const polluted = JSON.parse('{"__proto__":{"admin":true}}') as Record<string, unknown>
    expect(normalizeHostCardAction(foggleEvent('refresh_highlights', 'nope'))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('refresh_highlights', ['card']))).toBeUndefined()
    expect(normalizeHostCardAction(foggleEvent('refresh_highlights', polluted))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('submit_form', polluted))).toBeUndefined()
    expect(normalizeHostCardAction(foggleEvent('refresh_highlights', undefined))).toEqual({
      surfaceId: 'foggle_property_approval_proj_links',
      actionId: 'refresh_highlights',
      payload: {},
      source: 'foggle-action',
    })
  })

  it('allowlists retry card ids and rejects unknown retry keys', () => {
    expect(normalizeHostCardAction(foggleEvent('retry_highlights', { card: 'highlights' }))?.payload).toEqual({ card: 'highlights' })
    expect(normalizeHostCardAction(foggleEvent('retry_highlights', {}))?.payload).toEqual({})
    expect(normalizeHostCardAction(foggleEvent('retry_highlights', { card: 'unknown' }))).toBeUndefined()
    expect(normalizeHostCardAction(foggleEvent('retry_highlights', { card: 'highlights', extra: true }))).toBeUndefined()
  })

  it('lets generic a2ui-action names pass with a validated record context', () => {
    expect(normalizeHostCardAction(a2uiEvent('submit_form', { field: 'ok' }))).toEqual({
      surfaceId: 'foggle_property_approval_proj_links',
      actionId: 'submit_form',
      payload: { field: 'ok' },
      source: 'a2ui-action',
    })
    expect(normalizeHostCardAction(foggleEvent('submit_form', { field: 'ok' }))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('submit_form\u0000', { field: 'ok' }))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('a'.repeat(65), { field: 'ok' }))).toBeUndefined()
    expect(normalizeHostCardAction(a2uiEvent('', { field: 'ok' }))).toBeUndefined()
  })
})

describe('query mapping and validation', () => {
  it('maps pending properties for a non-fixture project and catalog labels', () => {
    const mapped = queryToCardSlots({
      source: 'pending',
      projectConfig: { projectId: 'proj_mill_west' },
      pending: {
        pendingProperties: [
          { key: 'torque_nm', inferredType: 'number', seenCount: 12, firstSeen: '2026-12-21T00:00:00Z', suggestedDescription: 'fastener torque nm' },
        ],
        pendingTruncated: false,
      },
      catalog: { properties: [{ key: 'torque_nm', description: 'spindle torque' }] },
    })
    expect(mapped.element).toBe('foggle-property-approval-card')
    expect(mapped.surfaceId).toBe('foggle_property_approval_proj_mill_west')
    expect(mapped.model?.pending).toEqual([
      {
        key: 'torque_nm',
        label: 'spindle torque',
        inferredType: 'number',
        seenCount: 12,
        suggestedDescription: 'fastener torque nm',
      },
    ])
  })

  it('maps golf and factory query titles from catalog descriptions', () => {
    const golf = queryToCardSlots({
      projectConfig: { projectId: 'proj_links_open' },
      request: { projectId: 'proj_links_open', template: 'aggregate', event: 'round.started', groupBy: ['course_id'] },
      response: { rows: [{ group: ['north'], measures: { count: 8 } }], actorKind: 'person', suppressedGroups: 1 },
      catalog: {
        events: [{ name: 'round.started', description: 'golfer started a round' }],
        properties: [{ key: 'course_id', description: 'course id' }],
      },
    })
    expect(golf.surfaceId).toBe('foggle_breakdown_proj_links_open')
    expect(golf.model?.title).toBe('golfer started a round by course id')

    const factory = queryToCardSlots({
      projectConfig: { projectId: 'proj_cell_nine' },
      request: { projectId: 'proj_cell_nine', template: 'aggregate', event: 'cell.checked', groupBy: ['st_code'] },
      response: { rows: [{ group: ['ST6'], measures: { count: 3 } }], actorKind: 'device', suppressedGroups: 0 },
      catalog: { events: [{ name: 'cell.checked' }], properties: [{ key: 'st_code' }] },
    })
    expect(factory.model?.title).toBe('"cell.checked" by "st_code"')
    expect(factory.model?.items).toEqual([{ label: '"ST6"', valueLabel: '3', barPct: 100 }])
  })

  it('rejects missing or non-string filter ops and reversed date windows', () => {
    expect(
      validateQueryRequest(
        {
          projectId: 'proj_links_open',
          from: '2026-12-19',
          to: '2026-12-25',
          template: 'aggregate',
          filters: [{ key: 'strokes', value: 3 }],
        },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_op' })
    expect(
      validateQueryRequest(
        {
          projectId: 'proj_links_open',
          from: '2026-12-19',
          to: '2026-12-25',
          template: 'aggregate',
          filters: [{ key: 'strokes', operator: 1 as unknown as string, value: 3 }],
        },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_op' })
    expect(
      validateQueryRequest(
        { projectId: 'proj_links_open', from: '2026-12-25', to: '2026-12-19', template: 'aggregate' },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'from_after_to' })
    expect(
      validateQueryRequest(
        {
          projectId: 'proj_links_open',
          from: '2026-12-19',
          to: '2026-12-25',
          template: 'aggregate',
          filters: [null as unknown as { key: string; operator: string }],
        },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_op' })
    expect(
      validateQueryRequest(
        { projectId: 'proj_links_open', from: '2026-02-30', to: '2026-03-02', template: 'aggregate' },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'invalid_window' })
    expect(
      validateQueryRequest(
        { projectId: 'proj_links_open', template: 'aggregate', groupBy: ['toString'] },
        { allowlist: ['strokes'] },
      ),
    ).toEqual({ ok: false, status: 400, code: 'invalid_input', reason: 'key_not_allowlisted' })
  })

  it('falls back to a humanized key when a pending label fails description sanitizing', () => {
    const mapped = queryToCardSlots({
      source: 'pending',
      projectConfig: { projectId: 'proj_mill_west' },
      pending: {
        pendingProperties: [{ key: 'torque_nm', inferredType: 'number', seenCount: 2, label: 'bad\nlabel' }],
      },
    })
    expect(mapped.model?.pending).toEqual([
      { key: 'torque_nm', label: 'Torque nm', inferredType: 'number', seenCount: 2 },
    ])
  })

  it('validates catalog descriptions by UTF-8 bytes and the character allowlist', () => {
    expect(validateCatalogDescription('a'.repeat(160))).toEqual({ ok: true, utf8Bytes: 160 })
    expect(validateCatalogDescription('a'.repeat(161))).toEqual({ ok: false, reason: 'description_over_160_utf8_bytes' })
    expect(validateCatalogDescription('é'.repeat(80))).toEqual({ ok: false, reason: 'description_character_not_allowed' })
  })
})
