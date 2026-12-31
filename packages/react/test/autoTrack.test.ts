import { describe, expect, it } from 'vitest'
import {
  classifyDwellDurationBucket,
  classifyScrollDepthBucket,
  describeCoarseEnvironment,
  describeEnvironment,
  describeInteraction,
  describeInteractionWithRedaction,
  describeWidget,
  isEngagementEvent,
  isIgnoredElement,
  isMaskedElement,
  isNativeActivation,
  resolveAutoTrack,
  stripQuery,
} from '../src/autoTrack.js'
import type { InteractionTarget } from '../src/autoTrack.js'

class FakeTarget implements InteractionTarget {
  tagName: string
  private attrs: Record<string, string>
  private classes: string[]
  parent?: FakeTarget

  constructor(
    tagName: string,
    attrs: Record<string, string> = {},
    parent?: FakeTarget,
  ) {
    this.tagName = tagName.toUpperCase()
    this.attrs = attrs
    this.parent = parent
    this.classes = (attrs.class ?? '').split(/\s+/).filter(Boolean)
  }

  get parentElement(): FakeTarget | null {
    return this.parent ?? null
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }

  private matches(selector: string): boolean {
    const parts = selector.trim().match(/^([a-z]*)((?:[.#][\w-]+|\[[^\]=]+\])*)$/i)
    if (!parts) return false
    const [, tag, rest] = parts
    if (tag && this.tagName !== tag.toUpperCase()) return false
    for (const token of rest.match(/[.#][\w-]+|\[[^\]]+\]/g) ?? []) {
      if (token.startsWith('.')) {
        if (!this.classes.includes(token.slice(1))) return false
      } else {
        const attr = token.slice(1, -1)
        if (this.getAttribute(attr) === null) return false
      }
    }
    return true
  }

  closest(selector: string): InteractionTarget | null {
    const list = selector.split(',').map((s) => s.trim())
    for (let node: FakeTarget | undefined = this; node; node = node.parent) {
      if (list.some((sel) => node!.matches(sel))) return node
    }
    return null
  }
}

describe('resolveAutoTrack', () => {
  it('defaults to disabled when omitted or false', () => {
    expect(resolveAutoTrack().enabled).toBe(false)
    expect(resolveAutoTrack().events).toEqual([])
    expect(resolveAutoTrack().dependencyCalls).toBeUndefined()
    expect(resolveAutoTrack(false).enabled).toBe(false)
    expect(resolveAutoTrack(false).events).toEqual([])
  })

  it('enables full rich capture when true', () => {
    const resolved = resolveAutoTrack(true)
    expect(resolved.enabled).toBe(true)
    expect(resolved.events).toEqual(['click', 'keydown', 'submit'])
    expect(resolved.detail).toBe(true)
    expect(resolved.env).toBe(true)
    expect(resolved.dwell).toBe(true)
    expect(resolved.webVitals).toBe(true)
    expect(resolved.runtimeErrors.uncaughtErrors).toBe(true)
    expect(resolved.navigationContext.scrollDepthBucket).toBe(true)
    expect(resolved.dependencyCalls).toEqual({})
  })

  it('supports per-category and per-field opt-outs plus legacy aliases', () => {
    const resolved = resolveAutoTrack({
      dwellTiming: false,
      runtimeErrors: false,
      coarseEnvironment: { localeAndTimezone: false },
      dependencyCalls: false,
    })
    expect(resolved.enabled).toBe(true)
    expect(resolved.dwell).toBe(false)
    expect(resolved.runtimeErrors.uncaughtErrors).toBe(false)
    expect(resolved.coarseEnvironment.localeAndTimezone).toBe(false)
    expect(resolved.coarseEnvironment.browserFamily).toBe(true)
    expect(resolved.dependencyCalls).toBeUndefined()

    const legacy = resolveAutoTrack({ detail: false, env: false, dwell: false, network: false })
    expect(legacy.detail).toBe(false)
    expect(legacy.env).toBe(false)
    expect(legacy.dwell).toBe(false)
    expect(legacy.dependencyCalls).toBeUndefined()
  })

  it('supports selected-stream dependencyCalls-only capture', () => {
    const resolved = resolveAutoTrack({ dependencyCalls: true })
    expect(resolved.enabled).toBe(true)
    expect(resolved.events).toEqual([])
    expect(resolved.detail).toBe(false)
    expect(resolved.env).toBe(false)
    expect(resolved.dwell).toBe(false)
    expect(resolved.dependencyCalls).toEqual({})

    const legacyNetworkOnly = resolveAutoTrack({ network: true })
    expect(legacyNetworkOnly.events).toEqual([])
    expect(legacyNetworkOnly.dependencyCalls).toEqual({})
  })

  it('merges clicks, keyboard and explicit event types without duplicates', () => {
    const resolved = resolveAutoTrack({ keyboard: true, events: ['dblclick', 'click', 'submit'] })
    expect(resolved.events).toEqual(['click', 'keydown', 'dblclick', 'submit'])
    expect(resolveAutoTrack({ clicks: false, keyboard: false, events: [] }).events).toEqual([])
  })
})

describe('isEngagementEvent & isNativeActivation', () => {
  it('classifies engagement events and native activation controls', () => {
    expect(isEngagementEvent('click')).toBe(true)
    expect(isEngagementEvent('submit')).toBe(true)
    expect(isEngagementEvent('focusin')).toBe(false)

    const button = new FakeTarget('button')
    const icon = new FakeTarget('span', {}, button)
    const card = new FakeTarget('div', { role: 'button' })
    expect(isNativeActivation(icon)).toBe(true)
    expect(isNativeActivation(card)).toBe(false)
  })
})

describe('describeInteraction & privacy zones (F05)', () => {
  it('captures structure, allowlisted ARIA roles, safe action tokens, and scrubbed data-foggle-label', () => {
    const button = new FakeTarget('button', {
      role: 'switch',
      'data-action': 'wallet.open',
      'data-foggle-label': 'Open wallet',
    })
    const icon = new FakeTarget('span', {}, button)
    expect(describeInteraction(icon)).toEqual({
      source: 'auto',
      element: 'button',
      role: 'switch',
      action: 'wallet.open',
      accessible_label: 'Open wallet',
    })
  })

  it('suppresses data-foggle-ignore and masks data-foggle-mask / sensitive form controls', () => {
    const ignored = new FakeTarget('div', { 'data-foggle-ignore': 'true' })
    const child = new FakeTarget('button', {}, ignored)
    expect(isIgnoredElement(child)).toBe(true)

    const masked = new FakeTarget('div', { 'data-foggle-mask': 'true' })
    const maskedBtn = new FakeTarget('button', { 'data-action': 'secret.click' }, masked)
    expect(isMaskedElement(maskedBtn)).toBe(true)
    expect(describeInteractionWithRedaction(maskedBtn)).toEqual({
      properties: { source: 'auto', element: 'masked', role: 'masked', action: 'masked' },
      redacted: ['dom_redacted'],
    })

    const passwordInput = new FakeTarget('input', { type: 'password' })
    expect(describeInteraction(passwordInput)).toEqual({
      source: 'auto',
      element: 'input',
      input_type: 'sensitive',
    })
  })
})

describe('describeCoarseEnvironment (F02) & buckets (F08)', () => {
  it('emits coarse buckets and never raw userAgent, platform, or exact viewport', () => {
    const meta = describeCoarseEnvironment({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      platform: 'MacIntel',
      language: 'en-US',
      timezone: 'America/Chicago',
      viewport: { width: 1512, height: 823 },
      url: 'https://app.example.com/users/jane.doe@example.com/orders?token=secret#frag',
    })
    expect(meta).toEqual({
      device_class: 'desktop',
      operating_system_family: 'macos',
      platform: 'macos',
      browser_family: 'chrome',
      browser_major_version: '126',
      mobile: false,
      viewport_bucket: 'xl',
      locale: 'en-US',
      timezone: 'America/Chicago',
      page_url: 'https://app.example.com/users/:identifier/orders',
      page_path: '/users/:identifier/orders',
    })
    expect(meta).not.toHaveProperty('userAgent')
    expect(meta.platform).not.toBe('MacIntel')
    expect(meta).not.toHaveProperty('viewport')
    expect(describeEnvironment).toBe(describeCoarseEnvironment)
    expect(stripQuery('https://app.example.com/reset/abc123def456?token=1#x')).toBe(
      'https://app.example.com/reset/:identifier',
    )
  })

  it('drops widget description and buckets dwell + scroll depth', () => {
    expect(
      describeWidget({ id: 'wallet.balance', label: 'Wallet balance', description: 'Secret desc' }, 'Wallet'),
    ).toEqual({ widgetName: 'Wallet balance', component: 'Wallet' })
    expect(classifyDwellDurationBucket(500)).toBe('under_1s')
    expect(classifyDwellDurationBucket(2_500)).toBe('1_to_3s')
    expect(classifyDwellDurationBucket(15_000)).toBe('10_to_30s')
    expect(classifyDwellDurationBucket(130_000)).toBe('over_120s')
    expect(classifyScrollDepthBucket(80)).toBe(75)
  })
})
