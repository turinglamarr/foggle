import { describe, expect, it } from 'vitest'
import type { FoggleEventV2 } from '@foggle/core'
import {
  countPayloadFields,
  describePayloadValue,
  envelopeFields,
  formatPreviewValue,
  matchesWidgetOrSlot,
  metadataFields,
  metadataPreview,
  rawEventJson,
} from '../demo/src/eventPayload.ts'

function storedEvent(value: unknown): FoggleEventV2 {
  return JSON.parse(JSON.stringify(value)) as FoggleEventV2
}

const RICH_EVENT = storedEvent({
  customEnvelope: 'custom envelope value',
  id: 'event-rich',
  ts: 1_798_000_000_000,
  v: 2,
  event: '$interaction',
  session: 'session-one',
  anon: 'anonymous-one',
  user: 'user-one',
  userSig: 'signature-one',
  buildId: 'northstar-2026.12',
  sampleRate: 0,
  redacted: ['url.query'],
  properties: {
    widget: 'wallet.balance',
    route: '/studio/',
    source: 'auto',
    dwelt: 0,
    consented: false,
    emptyText: '',
    missingValue: null,
    detail: { element: 'button', target: { role: 'switch' } },
    env: { platform: 'Linux', languages: ['en-US', 'fr-FR'] },
    'custom-key': [{ step: 1 }, { step: 2 }],
  },
})

const BASIC_EVENT = storedEvent({ id: 'event-basic', ts: 1_798_000_000_000, v: 2, event: '$navigation' })

function eventWithMetadata(count: number): FoggleEventV2 {
  return storedEvent({
    ...BASIC_EVENT,
    properties: {
      widget: 'wallet.balance',
      ...Object.fromEntries(
        Array.from({ length: count }, (_, index) => [`custom${String(index + 1)}`, `value${String(index + 1)}`]),
      ),
    },
  })
}

describe('stored event payload', () => {
  it('surfaces every top-level envelope field, including unknown and zero-valued fields', () => {
    const fields = envelopeFields(RICH_EVENT)
    expect(fields.map((field) => field.name).toSorted()).toEqual([
      'anon',
      'buildId',
      'customEnvelope',
      'event',
      'id',
      'properties',
      'redacted',
      'sampleRate',
      'session',
      'ts',
      'user',
      'userSig',
      'v',
    ])
    expect(Object.fromEntries(fields.map((field) => [field.name, field.value]))).toMatchObject({
      id: 'event-rich',
      ts: 1_798_000_000_000,
      v: 2,
      event: '$interaction',
      session: 'session-one',
      anon: 'anonymous-one',
      user: 'user-one',
      userSig: 'signature-one',
      buildId: 'northstar-2026.12',
      sampleRate: 0,
      redacted: ['url.query'],
      customEnvelope: 'custom envelope value',
    })
  })

  it('surfaces every metadata key and nested object or array without dropping falsy values', () => {
    const fields = metadataFields(RICH_EVENT)
    expect(fields.map((field) => field.name)).toEqual([
      'widget',
      'route',
      'source',
      'dwelt',
      'consented',
      'emptyText',
      'missingValue',
      'detail',
      'env',
      'custom-key',
    ])
    expect(Object.fromEntries(fields.map((field) => [field.name, field.value]))).toEqual(RICH_EVENT.properties)

    const detail = describePayloadValue(fields.find((field) => field.name === 'detail')?.value)
    expect(detail).toEqual({
      kind: 'branch',
      emptyLabel: 'empty object',
      entries: [
        { name: 'element', value: 'button' },
        { name: 'target', value: { role: 'switch' } },
      ],
    })
    expect(detail.kind === 'branch' ? detail.entries.map((entry) => describePayloadValue(entry.value)) : []).toEqual([
      { kind: 'leaf', text: 'button' },
      { kind: 'branch', emptyLabel: 'empty object', entries: [{ name: 'role', value: 'switch' }] },
    ])
    expect(describePayloadValue(['en-US', 'fr-FR'])).toEqual({
      kind: 'branch',
      emptyLabel: 'empty list',
      entries: [
        { name: '0', value: 'en-US' },
        { name: '1', value: 'fr-FR' },
      ],
    })
    expect([0, false, '', null].map(describePayloadValue)).toEqual([
      { kind: 'leaf', text: '0' },
      { kind: 'leaf', text: 'false' },
      { kind: 'leaf', text: '""' },
      { kind: 'leaf', text: 'null' },
    ])
  })

  it('returns the exact stored event as raw JSON and counts all of its fields', () => {
    const original = JSON.stringify(RICH_EVENT)
    expect(JSON.parse(rawEventJson(RICH_EVENT))).toEqual(JSON.parse(original))
    expect(countPayloadFields(RICH_EVENT)).toBe(23)
    expect(JSON.stringify(RICH_EVENT)).toBe(original)
  })

  it('shows events without metadata as only their envelope', () => {
    expect(metadataFields(BASIC_EVENT)).toEqual([])
    expect(envelopeFields(BASIC_EVENT)).toEqual([
      { name: 'id', value: 'event-basic' },
      { name: 'ts', value: 1_798_000_000_000 },
      { name: 'v', value: 2 },
      { name: 'event', value: '$navigation' },
    ])
    expect(countPayloadFields(BASIC_EVENT)).toBe(4)
    expect(metadataPreview(BASIC_EVENT)).toEqual({ shown: [], hiddenCount: 0 })
  })

  it('keeps a properties value that is not an object visible among the event fields', () => {
    const event = storedEvent({ ...BASIC_EVENT, properties: 'unexpected properties value' })
    expect(envelopeFields(event)).toContainEqual({ name: 'properties', value: 'unexpected properties value' })
  })

  it.each([
    { count: 1, shownCount: 1, hiddenCount: 0 },
    { count: 3, shownCount: 3, hiddenCount: 0 },
    { count: 4, shownCount: 3, hiddenCount: 1 },
    { count: 7, shownCount: 3, hiddenCount: 4 },
  ])('previews $shownCount of $count metadata keys and reports $hiddenCount remaining', ({ count, shownCount, hiddenCount }) => {
    const event = eventWithMetadata(count)
    const preview = metadataPreview(event)
    expect(preview.shown).toEqual(
      [
        { name: 'custom1', value: 'value1' },
        { name: 'custom2', value: 'value2' },
        { name: 'custom3', value: 'value3' },
      ].slice(0, shownCount),
    )
    expect(preview.hiddenCount).toBe(hiddenCount)
    expect(metadataFields(event).filter((field) => field.name !== 'widget')).toHaveLength(count)
  })

  it('excludes metadata already shown as summary tokens from the additional preview', () => {
    expect(metadataPreview(RICH_EVENT)).toEqual({
      shown: [
        { name: 'source', value: 'auto' },
        { name: 'dwelt', value: 0 },
        { name: 'consented', value: false },
      ],
      hiddenCount: 5,
    })
    expect(formatPreviewValue({ platform: 'Linux' })).toBe('{"platform":"Linux"}')
  })

  it('previews accessible label and role ahead of other interaction metadata', () => {
    const event = storedEvent({
      ...BASIC_EVENT,
      event: '$interaction',
      properties: {
        widget: 'wallet.balance',
        route: '/studio/',
        interaction_type: 'click',
        source: 'auto',
        device_class: 'desktop',
        element: 'button',
        role: 'button',
        accessible_label: 'Transfer',
        action: 'clicked',
        event_name: 'wallet_balance_clicked',
        object: 'wallet.balance',
        ui_object_detail: 'Transfer',
        surface_hierarchy: 'studio',
        page_title: 'Studio Lab',
        page_path: '/studio/',
      },
    })
    expect(metadataPreview(event)).toEqual({
      shown: [
        { name: 'event_name', value: 'wallet_balance_clicked' },
        { name: 'object', value: 'wallet.balance' },
        { name: 'action', value: 'clicked' },
      ],
      hiddenCount: 9,
    })
    expect(metadataFields(event).slice(0, 4)).toEqual([
      { name: 'event_name', value: 'wallet_balance_clicked' },
      { name: 'object', value: 'wallet.balance' },
      { name: 'action', value: 'clicked' },
      { name: 'ui_object_detail', value: 'Transfer' },
    ])
  })

  it('matches an event by its widget or slot and rejects unrelated values', () => {
    const event = storedEvent({ ...BASIC_EVENT, properties: { widget: 'wallet.balance', slot: 'home.feed' } })
    expect(matchesWidgetOrSlot(event, 'wallet.balance')).toBe(true)
    expect(matchesWidgetOrSlot(event, 'home.feed')).toBe(true)
    expect(matchesWidgetOrSlot(event, 'help.link')).toBe(false)
    expect(matchesWidgetOrSlot(BASIC_EVENT, 'wallet.balance')).toBe(false)
  })
})
