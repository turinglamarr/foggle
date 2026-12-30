import { describe, expect, it } from 'vitest'
import {
  classifyDwellDurationBucket,
  classifyScrollDepthBucket,
  describeCoarseEnvironment,
  describeInteractionWithRedaction,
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
      browser_family: 'safari',
      viewport_bucket: 'xs',
      locale: 'en-US',
      timezone: 'America/Chicago',
      page_url: 'https://app.example.com/home',
    })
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
      properties: { source: 'auto', element: 'button', accessible_label: '[redacted]' },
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
