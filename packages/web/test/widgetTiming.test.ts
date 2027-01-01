import { describe, expect, it } from 'vitest'
import { createWidgetTimingRegistry, stampAvailableWidgetTiming } from '../src/widgetTiming.js'

describe('stampAvailableWidgetTiming', () => {
  it('stamps widget, load_ms, render_ms, and dwell_ms when every value is known', () => {
    const stamped = stampAvailableWidgetTiming(
      { interaction_type: 'click' },
      'wallet.balance',
      { loadMilliseconds: 120, renderMilliseconds: 8, dwellMilliseconds: 2400 },
    )
    expect(stamped).toEqual({
      interaction_type: 'click',
      widget: 'wallet.balance',
      load_ms: 120,
      render_ms: 8,
      dwell_ms: 2400,
    })
  })

  it('stamps only the known timing and leaves the interaction otherwise unchanged', () => {
    expect(
      stampAvailableWidgetTiming({ interaction_type: 'click' }, 'wallet.balance', { dwellMilliseconds: 900 }),
    ).toEqual({ interaction_type: 'click', widget: 'wallet.balance', dwell_ms: 900 })

    expect(stampAvailableWidgetTiming({ interaction_type: 'click' }, undefined, undefined)).toEqual({
      interaction_type: 'click',
    })

    expect(stampAvailableWidgetTiming({ interaction_type: 'click' }, 'wallet.balance', {})).toEqual({
      interaction_type: 'click',
      widget: 'wallet.balance',
    })
  })

  it('keeps explicit caller values instead of overwriting them', () => {
    const stamped = stampAvailableWidgetTiming(
      { widget: 'caller.widget', load_ms: 5, render_ms: 6, dwell_ms: 7 },
      'wallet.balance',
      { loadMilliseconds: 120, renderMilliseconds: 8, dwellMilliseconds: 2400 },
    )
    expect(stamped).toEqual({ widget: 'caller.widget', load_ms: 5, render_ms: 6, dwell_ms: 7 })
  })
})

describe('createWidgetTimingRegistry', () => {
  it('returns only recorded timing and omits timing that was never recorded', () => {
    const registry = createWidgetTimingRegistry()
    expect(registry.readWidgetTiming('wallet.balance')).toEqual({})

    registry.recordLoadMilliseconds('wallet.balance', 120.4)
    registry.recordRenderMilliseconds('wallet.balance', 8.2)
    registry.recordRenderMilliseconds('wallet.balance', 40)
    const unregister = registry.registerDwellReader('wallet.balance', () => 2400.6)

    expect(registry.readWidgetTiming('wallet.balance')).toEqual({
      loadMilliseconds: 120,
      renderMilliseconds: 8,
      dwellMilliseconds: 2401,
    })

    unregister()
    expect(registry.readWidgetTiming('wallet.balance')).toEqual({
      loadMilliseconds: 120,
      renderMilliseconds: 8,
    })
  })

  it('ignores invalid timing instead of storing it', () => {
    const registry = createWidgetTimingRegistry()
    registry.recordLoadMilliseconds('wallet.balance', Number.NaN)
    registry.recordRenderMilliseconds('wallet.balance', -1)
    registry.registerDwellReader('wallet.balance', () => undefined)
    expect(registry.readWidgetTiming('wallet.balance')).toEqual({})
  })
})
