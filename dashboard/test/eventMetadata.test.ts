/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FoggleEventV2 } from '@foggle/core'
import { EventPayloadInspector } from '../../demo/src/EventPayloadInspector'
import { formatPreviewValue, metadataFields, metadataPreview } from '../../demo/src/eventPayload'

const INTERACTION_EVENT: FoggleEventV2 = {
  id: 'interaction-accessible-name',
  ts: 1_798_000_000_000,
  v: 2,
  event: '$interaction',
  properties: {
    widget: 'wallet.balance',
    route: '/studio/',
    interaction_type: 'click',
    source: 'auto',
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
    browser_family: 'chrome',
    browser_major_version: '126',
    platform: 'macos',
    mobile: false,
  },
}

describe('Studio event metadata view', () => {
  it('shows accessible label and role first in the event row preview', () => {
    const preview = metadataPreview(INTERACTION_EVENT)
    expect(preview.shown.map((entry) => `${entry.name}:${formatPreviewValue(entry.value)}`)).toEqual([
      'event_name:wallet_balance_clicked',
      'object:wallet.balance',
      'action:clicked',
    ])
  })

  it('renders taxonomy, accessible label, and ambient context in the metadata inspector', () => {
    const markup = renderToStaticMarkup(createElement(EventPayloadInspector, { event: INTERACTION_EVENT }))
    expect(markup).toContain('accessible_label')
    expect(markup).toContain('Transfer')
    expect(markup).toContain('event_name')
    expect(markup).toContain('wallet_balance_clicked')
    expect(markup).toContain('page_title')
    expect(markup).toContain('Studio Lab')
    expect(markup).toContain('browser_major_version')
    expect(markup).toContain('surface_hierarchy')
    expect(markup).toContain('role')
    expect(markup).toContain('button')
    expect(markup).toContain('Metadata')
    expect(metadataFields(INTERACTION_EVENT).slice(0, 3)).toEqual([
      { name: 'event_name', value: 'wallet_balance_clicked' },
      { name: 'object', value: 'wallet.balance' },
      { name: 'action', value: 'clicked' },
    ])
    expect(markup).not.toContain('selector')
    expect(markup).not.toContain('xpath')
  })
})
