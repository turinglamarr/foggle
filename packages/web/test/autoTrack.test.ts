/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import {
  classifyDwellDurationBucket,
  classifyScrollDepthBucket,
  describeCoarseEnvironment,
  describeEventTaxonomy,
  describeInteractionWithRedaction,
  enrichStudioEventProperties,
  normalizePagePathForTelemetry,
  resolveAutoTrack,
  sanitizePageUrl,
  sanitizeReferrerOrigin,
  sanitizeRuntimeError,
  scrubSensitiveText,
  stripInvisibleCharacters,
} from '../src/index.js'

describe('@NISTY F01 page-path normalization', () => {
  it('scrubs every security-spec probe path cleanly', () => {
    expect(normalizePagePathForTelemetry('/users/jane.doe@example.com/orders')).toBe('/users/:identifier/orders')
    expect(normalizePagePathForTelemetry('/reset/abc123def456')).toBe('/reset/:identifier')
    expect(normalizePagePathForTelemetry('/invite/kJ8sPq2')).toBe('/invite/:identifier')
    expect(normalizePagePathForTelemetry('/files/550e8400-e29b-41d4-a716-446655440000')).toBe('/files/:identifier')
    expect(normalizePagePathForTelemetry('/t/eyJhbGciOiJIUzI1NiJ9')).toBe('/t/:identifier')
    expect(normalizePagePathForTelemetry('/p/%6a%61ne@x.com')).toBe('/p/:identifier')
  })

  it('strips query, hash, matrix params, and userinfo from page_url and keeps origin-only referrer', () => {
    expect(
      sanitizePageUrl('https://user:pass@app.example.com/users/jane@example.com;v=1?token=secret#frag'),
    ).toBe('https://app.example.com/users/:identifier')
    expect(
      sanitizePageUrl('https://app.example.com/search?plan=pro&email=jane@example.com', ['plan', 'email']),
    ).toBe('https://app.example.com/search?plan=pro&email=%5Bredacted%5D')
    expect(sanitizeReferrerOrigin('https://partner.example.com/private/reset/abc123?tok=1#h')).toBe(
      'https://partner.example.com',
    )
  })
})

describe('@NISTY F04, F06, F10 scrubbing and error sanitization', () => {
  it('strips invisible characters (F10) and scrubs emails, JWTs, AWS keys, SSNs, Luhn cards, and phones (F04)', () => {
    expect(stripInvisibleCharacters('he\u200Bllo\u202E\u2800')).toBe('hello')
    expect(scrubSensitiveText('contact jane@example.com').value).toBe('contact [redacted]')
    expect(scrubSensitiveText('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc').redacted).toBe(true)
    expect(scrubSensitiveText('AKIAIOSFODNN7EXAMPLE').value).toBe('[redacted]')
    expect(scrubSensitiveText('123-45-6789').value).toBe('[redacted]')
    expect(scrubSensitiveText('4111 1111 1111 1111').value).toBe('[redacted]')
    expect(scrubSensitiveText('+1 (555) 123-4567').redacted).toBe(true)
  })

  it('sanitizes runtime errors by reducing URLs to origin, allowlisting error_name, and scrubbing PII (F06)', () => {
    const cleaned = sanitizeRuntimeError({
      name: 'TypeError',
      message: 'Failed fetch https://api.example.com/users/jane@example.com?token=abc for jane@example.com',
      filename: 'https://app.example.com/assets/app.js?v=123#line',
      lineNumber: 42,
      columnNumber: 7,
    })
    expect(cleaned).toEqual({
      error_name: 'TypeError',
      error_message: 'Failed fetch https://api.example.com for [redacted]',
      error_source_file: 'https://app.example.com/assets/app.js',
      error_line_number: 42,
      error_column_number: 7,
    })
    expect(sanitizeRuntimeError({ name: 'CustomSecretError', message: 'boom' }).error_name).toBe('Error')
  })
})

describe('resolveAutoTrack, F02 coarse environment, F05 masking, and F08 buckets', () => {
  it('defaults off, enables rich defaults on true, and supports opt-outs', () => {
    expect(resolveAutoTrack().enabled).toBe(false)
    expect(resolveAutoTrack(false).enabled).toBe(false)
    const rich = resolveAutoTrack(true)
    expect(rich.enabled).toBe(true)
    expect(rich.dependencyCalls).toEqual({})
    expect(rich.events).toEqual(['click', 'keydown', 'submit'])
    const optedOut = resolveAutoTrack({ dwellTiming: false, dependencyCalls: false })
    expect(optedOut.dwell).toBe(false)
    expect(optedOut.dependencyCalls).toBeUndefined()
  })

  it('emits F02 coarse environment buckets with zero raw userAgent or exact pixel viewport', () => {
    const env = describeCoarseEnvironment({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      language: 'en-US',
      timezone: 'America/Chicago',
      viewport: { width: 393, height: 852 },
      url: 'https://app.example.com/home?secret=1',
    })
    expect(env).toEqual({
      device_class: 'mobile',
      operating_system_family: 'ios',
      platform: 'ios',
      browser_family: 'safari',
      mobile: true,
      viewport_bucket: 'xs',
      locale: 'en-US',
      timezone: 'America/Chicago',
      page_url: 'https://app.example.com/home',
      page_path: '/home',
    })
    expect(env).not.toHaveProperty('userAgent')
    expect(env).not.toHaveProperty('viewport')
  })

  it('captures privacy-safe page title, referrer origin, and previous path', () => {
    const env = describeCoarseEnvironment({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      language: 'en-US',
      viewport: { width: 1280, height: 800 },
      url: 'https://app.example.com/studio/?token=secret#frag',
      title: 'Studio Lab jane@example.com',
      referrer: 'https://partner.example.com/private/reset/abc123?tok=1#h',
      previousPath: '/users/jane.doe@example.com/orders',
    })
    expect(env.page_title).toBe('Studio Lab [redacted]')
    expect(env.referrer_origin).toBe('https://partner.example.com')
    expect(env.previous_path).toBe('/users/:identifier/orders')
    expect(env.page_path).toBe('/studio')
    expect(env.browser_major_version).toBe('126')
    expect(env.mobile).toBe(false)
    expect(String(env.page_url).includes('?')).toBe(false)
    expect(String(env.page_url).includes('#')).toBe(false)
  })

  it('scrubs data-foggle-label when it contains PII and drops invalid roles/actions', () => {
    const target = {
      tagName: 'BUTTON',
      getAttribute: (name: string) =>
        ({ role: 'made-up-role', 'data-action': 'INVALID ACTION!', 'data-foggle-label': 'Email jane@example.com' })[name] ?? null,
      closest: (sel: string) => (sel.includes('button') ? target : null),
    }
    const result = describeInteractionWithRedaction(target)
    expect(result).toEqual({
      properties: { source: 'auto', element: 'button', role: 'button', accessible_label: '[redacted]' },
      redacted: ['accessible_label'],
    })
    expect(classifyDwellDurationBucket(45_000)).toBe('30_to_120s')
    expect(classifyScrollDepthBucket(55)).toBe(50)
  })
})


describe('Pass 2 redaction regressions', () => {
  it('normalizes an encoded sensitive prefix so /%72eset/Ab12Cd34 becomes /reset/:identifier', () => {
    expect(normalizePagePathForTelemetry('/%72eset/Ab12Cd34')).toBe('/reset/:identifier')
  })

  it('finishes scrubbing a 20k-character input quickly', () => {
    const startedAt = performance.now()
    const scrubbed = scrubSensitiveText('a'.repeat(20_000) + '@' + 'b'.repeat(20_000))
    const elapsedMilliseconds = performance.now() - startedAt
    expect(elapsedMilliseconds).toBeLessThan(250)
    expect(scrubbed.value.length).toBeLessThanOrEqual(2048)
  })

  it('strips zero-width and NFKC disguises before reducing URLs in runtime errors', () => {
    const disguised = 'failed \u200bhttps://user:secret@api.example.com/v1/reset?token=abc'
    const fullwidth = 'failed ｈｔｔｐｓ：／／user:secret@api.example.com/private?token=abc'
    const disguisedResult = sanitizeRuntimeError({ name: 'Error', message: disguised })
    const fullwidthResult = sanitizeRuntimeError({ name: 'Error', message: fullwidth })
    expect(disguisedResult.error_message).not.toContain('secret')
    expect(disguisedResult.error_message).not.toContain('token=abc')
    expect(fullwidthResult.error_message).not.toContain('secret')
    expect(fullwidthResult.error_message).not.toContain('token=abc')
  })
})

function mountMarkup(markup: string): HTMLElement {
  document.body.innerHTML = markup
  return document.body
}

function requireElement(root: ParentNode, selector: string): Element {
  const found = root.querySelector(selector)
  if (found === null) throw new Error(`Missing test element ${selector}`)
  return found
}

function emittedKeys(properties: Record<string, unknown>): readonly string[] {
  return Object.keys(properties)
}

describe('accessible name and semantic role resolution', () => {
  it('reads aria-label, aria-labelledby, label for, title, alt, and visible text', () => {
    const root = mountMarkup(`
      <button id="aria" type="button" aria-label="Open wallet">ignored visible</button>
      <span id="labelled-by-text">Move money</span>
      <button id="labelled-by" type="button" aria-labelledby="labelled-by-text"></button>
      <label for="account-name">Account name</label>
      <input id="account-name" />
      <button id="titled" type="button" title="Dismiss confirmation"></button>
      <img id="portrait" alt="Maya Chen" />
      <button id="visible" type="button">Redeem points</button>
    `)

    expect(describeInteractionWithRedaction(requireElement(root, '#aria')).properties).toMatchObject({
      element: 'button',
      role: 'button',
      accessible_label: 'Open wallet',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#labelled-by')).properties.accessible_label).toBe(
      'Move money',
    )
    expect(describeInteractionWithRedaction(requireElement(root, '#account-name')).properties).toMatchObject({
      element: 'input',
      role: 'textbox',
      accessible_label: 'Account name',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#titled')).properties.accessible_label).toBe(
      'Dismiss confirmation',
    )
    expect(describeInteractionWithRedaction(requireElement(root, '#portrait')).properties.accessible_label).toBe(
      'Maya Chen',
    )
    expect(describeInteractionWithRedaction(requireElement(root, '#visible')).properties.accessible_label).toBe(
      'Redeem points',
    )
  })

  it('uses an explicit role and an implicit HTML role', () => {
    const root = mountMarkup(`
      <div id="tab" role="tab">Overview</div>
      <a id="help" href="#widget-help">Need a hand?</a>
      <select id="plan"><option>Pro</option></select>
    `)
    expect(describeInteractionWithRedaction(requireElement(root, '#tab')).properties).toMatchObject({
      element: 'div',
      role: 'tab',
      accessible_label: 'Overview',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#help')).properties).toMatchObject({
      element: 'a',
      role: 'link',
      accessible_label: 'Need a hand?',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#plan')).properties.role).toBe('combobox')
  })

  it('resolves a nested div, span, svg, or path to the interactive ancestor name and role', () => {
    const root = mountMarkup(`
      <button id="save" type="button">
        <div id="save-div"><span id="save-span">Save changes</span></div>
      </button>
      <div id="billing-tab" role="tab" aria-label="Billing">
        <div id="tab-child">icon</div>
      </div>
      <button id="icon-button" type="button" aria-label="Previous offer">
        <svg id="icon-svg"><title>Previous offer</title><path id="icon-path" d="M0 0"></path></svg>
      </button>
    `)

    expect(describeInteractionWithRedaction(requireElement(root, '#save-div')).properties).toMatchObject({
      element: 'button',
      role: 'button',
      accessible_label: 'Save changes',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#save-span')).properties.accessible_label).toBe(
      'Save changes',
    )
    expect(describeInteractionWithRedaction(requireElement(root, '#tab-child')).properties).toMatchObject({
      element: 'div',
      role: 'tab',
      accessible_label: 'Billing',
    })
    expect(describeInteractionWithRedaction(requireElement(root, '#icon-path')).properties).toMatchObject({
      element: 'button',
      role: 'button',
      accessible_label: 'Previous offer',
    })
  })

  it('redacts PII in accessible labels and never leaks input values or masked text', () => {
    const root = mountMarkup(`
      <button id="email-button" type="button" aria-label="Email jane@example.com"></button>
      <button id="card-button" type="button">Pay 4111 1111 1111 1111</button>
      <button id="token-button" type="button" title="Bearer abcdefghijklmnopqrstuvwxyz1234"></button>
      <label for="secret-email">Work email</label>
      <input id="secret-email" value="jane@example.com" />
      <button id="masked-button" type="button">
        Pay now
        <span data-foggle-mask="true">jane@example.com</span>
        <span data-foggle-ignore="true">secret token abcdef</span>
      </button>
      <span id="ignored-label" data-foggle-ignore="true">Hidden heading</span>
      <button id="ignored-labelled-by" type="button" aria-labelledby="ignored-label">Visible fallback</button>
    `)

    const email = describeInteractionWithRedaction(requireElement(root, '#email-button'))
    expect(email.properties.accessible_label).toBe('[redacted]')
    expect(email.redacted).toEqual(['accessible_label'])
    expect(JSON.stringify(email)).not.toContain('jane@example.com')

    const card = describeInteractionWithRedaction(requireElement(root, '#card-button'))
    expect(card.properties.accessible_label).toBe('[redacted]')
    expect(JSON.stringify(card)).not.toContain('4111')

    const token = describeInteractionWithRedaction(requireElement(root, '#token-button'))
    expect(token.properties.accessible_label).toBe('[redacted]')

    const input = describeInteractionWithRedaction(requireElement(root, '#secret-email'))
    expect(input.properties.accessible_label).toBe('Work email')
    expect(JSON.stringify(input)).not.toContain('jane@example.com')

    const masked = describeInteractionWithRedaction(requireElement(root, '#masked-button'))
    expect(masked.properties.accessible_label).toBe('Pay now')
    expect(JSON.stringify(masked)).not.toContain('jane@example.com')
    expect(JSON.stringify(masked)).not.toContain('secret token')

    expect(
      describeInteractionWithRedaction(requireElement(root, '#ignored-labelled-by')).properties.accessible_label,
    ).toBe('Visible fallback')
  })

  it('emits no CSS or XPath selector fields', () => {
    const root = mountMarkup(`<button id="plain" type="button">Continue</button>`)
    const result = describeInteractionWithRedaction(requireElement(root, '#plain'))
    expect(emittedKeys(result.properties)).toEqual(['source', 'element', 'role', 'accessible_label'])
    expect(result.properties).not.toHaveProperty('selector')
    expect(result.properties).not.toHaveProperty('css')
    expect(result.properties).not.toHaveProperty('xpath')
    expect(result.properties).not.toHaveProperty('path')
    expect(JSON.stringify(result)).not.toMatch(/nth-child|\/\/|querySelector/)
  })
})

describe('event taxonomy spine and studio enrichment', () => {
  it('emits the five-field core spine and UI-only extensions with a past-tense action and normalized hierarchy', () => {
    const taxonomy = describeEventTaxonomy({
      event: '$interaction',
      interactionType: 'click',
      widget: 'wallet.balance',
      role: 'button',
      element: 'button',
      actionToken: 'wallet.transfer',
      accessibleLabel: 'Transfer',
      accessPoint: 'main',
      route: '/users/jane.doe@example.com/orders',
    })
    expect(taxonomy.event_name).toBe('wallet_balance_clicked')
    expect(taxonomy.object).toBe('wallet.balance')
    expect(taxonomy.action).toBe('clicked')
    expect(taxonomy.object_detail).toBe('wallet.transfer')
    expect(taxonomy.ui_object_detail).toBe('Transfer')
    expect(taxonomy.ui_access_point).toBe('main')
    expect(taxonomy.surface_hierarchy).toBe('users/:identifier/orders')
    expect(taxonomy).not.toHaveProperty('context')
  })

  it('keeps taxonomy action past-tense when enriching a token action', () => {
    const enriched = enrichStudioEventProperties(
      '$interaction',
      {
        widget: 'wallet.balance',
        interaction_type: 'click',
        action: 'wallet.open',
        accessible_label: 'Open wallet',
        route: '/wallet',
      },
      { page_path: '/wallet', page_title: 'Wallet' },
    )
    expect(enriched.action).toBe('clicked')
    expect(enriched.object_detail).toBe('wallet.open')
    expect(enriched.event_name).toBe('wallet_balance_clicked')
    expect(enriched.page_title).toBe('Wallet')
    expect(enriched).not.toHaveProperty('context')
  })
})
