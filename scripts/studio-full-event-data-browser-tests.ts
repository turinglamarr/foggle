import { chromium, type Locator, type Page } from 'playwright'
import { describe, expect, it } from 'vitest'

interface PublishedStudio {
  readonly withServer: <Result>(run: (origin: string) => Promise<Result>) => Promise<Result>
  readonly securityPolicy: string
}

const RICH_EVENT = {
  id: 'stored-rich-interaction',
  ts: 1_798_000_000_000,
  v: 2,
  event: '$interaction',
  session: 'session-rich',
  anon: 'anonymous-rich',
  user: 'user-rich',
  buildId: 'northstar-2026.12',
  sampleRate: 1,
  redacted: ['url.query'],
  customEnvelope: 'custom-envelope-value',
  properties: {
    widget: 'wallet.balance',
    slot: 'home.feed',
    route: '/studio/',
    position: 2,
    interaction_type: 'click',
    source: 'seeded-rich-source',
    element: 'button',
    role: 'switch',
    detail: { target: 'checkout-panel', depth: 2 },
    env: { platform: 'Linux' },
    customSteps: ['opened-panel', 'saved-panel'],
    dwell: 1450,
  },
} as const

const SECOND_WALLET_EVENT = {
  id: 'stored-second-wallet',
  ts: 1_798_000_000_001,
  v: 2,
  event: '$impression',
  buildId: 'northstar-2026.12',
  sampleRate: 1,
  properties: { widget: 'wallet.balance', slot: 'home.feed', route: '/studio/', customMarker: 'second-wallet-marker' },
} as const

const SUPPORT_EVENT = {
  id: 'stored-support-interaction',
  ts: 1_798_000_000_002,
  v: 2,
  event: '$interaction',
  buildId: 'northstar-2026.12',
  sampleRate: 1,
  properties: { widget: 'help.link', slot: 'home.feed', route: '/studio/', interaction_type: 'click', customMarker: 'support-marker' },
} as const

const SEEDED_EVENTS = [SECOND_WALLET_EVENT, SUPPORT_EVENT, RICH_EVENT]

function summaryRow(metric: string, dimension: string, counts: number) {
  return { date: '2026-12-26', metric, dimension, counts, uniqueUsers: 8, minUsers: 5, updatedAt: 1_798_000_000_000 }
}

const GLOBAL_SUMMARY = {
  projectId: 'studio-demo',
  startDate: '2026-12-20',
  endDate: '2026-12-26',
  rollups: [
    summaryRow('kind', 'impression', 40),
    summaryRow('kind', 'interaction', 60),
    summaryRow('route', '/studio/', 100),
    summaryRow('widget', 'wallet.balance', 35),
    summaryRow('widget', 'help.link', 25),
  ],
}

async function settledDiagnostic(diagnostic: Promise<string>, settleMilliseconds = 100): Promise<readonly string[]> {
  return Promise.race([
    diagnostic.then((message) => [message]),
    new Promise<readonly string[]>((resolveWait) => setTimeout(() => resolveWait([]), settleMilliseconds)),
  ])
}

async function expectCleanDiagnostics(
  page: Page,
  diagnostics: Readonly<Record<'console' | 'page' | 'security', Promise<string>>>,
): Promise<void> {
  expect(await settledDiagnostic(diagnostics.console)).toEqual([])
  expect(await settledDiagnostic(diagnostics.page, 0)).toEqual([])
  expect(await settledDiagnostic(diagnostics.security, 0)).toEqual([])
  expect(await page.locator('[style]').count()).toBe(0)
}

async function withStudio(published: PublishedStudio, run: (page: Page) => Promise<void>): Promise<void> {
  await published.withServer(async (origin) => {
    const browser = await chromium.launch()
    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        permissions: ['clipboard-read', 'clipboard-write'],
      })
      const page = await context.newPage()
      const diagnostics = {
        console: page
          .waitForEvent('console', { predicate: (message) => message.type() === 'error', timeout: 0 })
          .then((message) => message.text()),
        page: page.waitForEvent('pageerror', { timeout: 0 }).then((error) => error.message),
        security: page
          .waitForEvent('console', {
            predicate: (message) => message.text().startsWith('test security policy violation'),
            timeout: 0,
          })
          .then((message) => message.text()),
      }
      Object.values(diagnostics).forEach((diagnostic) => void diagnostic.catch(() => undefined))

      await page.addInitScript((events) => {
        localStorage.setItem('foggle:events:v1', JSON.stringify(events))
        document.addEventListener('securitypolicyviolation', (event) => {
          console.warn('test security policy violation: ' + event.violatedDirective + ' ' + event.blockedURI)
        })
      }, SEEDED_EVENTS)

      await page.route('**/studio/cloud-config.json', (route) => route.fulfill({ json: { apiUrl: 'https://api.example.test' } }))
      await page.route('https://api.example.test/**', (route) => route.fulfill({ json: GLOBAL_SUMMARY }))

      const response = await page.goto(origin + '/studio/', { waitUntil: 'networkidle' })
      expect(response?.ok()).toBe(true)
      expect(response?.headers()['content-security-policy']).toBe(published.securityPolicy)
      await page.getByRole('navigation', { name: 'Studio sections' }).waitFor()

      await run(page)
      await expectCleanDiagnostics(page, diagnostics)

    } finally {
      await browser.close()
    }
  })
}

async function openSection(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Studio sections' })
    .getByRole('button', { name: new RegExp('^' + name) })
    .click()
}

async function openGlobalEvents(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Data scope' }).getByRole('button', { name: 'Global' }).click()
  await openSection(page, 'Events')
  await page.getByRole('heading', { name: 'Full event payloads' }).waitFor()
}

function eventRows(page: Page): Locator {
  return page
    .getByRole('region', { name: 'Event stream table' })
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: /^(Details|Hide)$/ }) })
}

async function ownEntries(inspector: Locator, sectionTitle: string): Promise<Readonly<Record<string, string>>> {
  return inspector.evaluate((element, title) => {
    const section = [...element.querySelectorAll('section')].find((candidate) =>
      candidate.querySelector('h4')?.firstChild?.textContent?.trim() === title,
    )
    const rows = [...(section?.querySelectorAll(':scope > dl > .event-payload-row') ?? [])]
    return Object.fromEntries(
      rows.map((row) => [
        row.querySelector(':scope > dt')?.textContent ?? '',
        row.querySelector(':scope > dd')?.textContent ?? '',
      ]),
    )
  }, sectionTitle)
}

async function expectFullPayload(inspector: Locator): Promise<void> {
  await inspector.waitFor({ state: 'visible' })
  const envelope = await ownEntries(inspector, 'Event fields')
  expect(Object.keys(envelope).toSorted()).toEqual([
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
    'v',
  ])
  expect(envelope).toMatchObject({
    id: 'stored-rich-interaction',
    v: '2',
    event: '$interaction',
    session: 'session-rich',
    anon: 'anonymous-rich',
    user: 'user-rich',
    buildId: 'northstar-2026.12',
    sampleRate: '1',
    customEnvelope: 'custom-envelope-value',
  })
  expect(envelope.ts).toContain('1798000000000')
  expect(envelope.redacted).toContain('url.query')

  const metadata = await ownEntries(inspector, 'Metadata')
  expect(Object.keys(metadata).toSorted()).toEqual([
    'customSteps',
    'detail',
    'dwell',
    'element',
    'env',
    'interaction_type',
    'position',
    'role',
    'route',
    'slot',
    'source',
    'widget',
  ])
  expect(metadata).toMatchObject({
    widget: 'wallet.balance',
    slot: 'home.feed',
    route: '/studio/',
    position: '2',
    interaction_type: 'click',
    source: 'seeded-rich-source',
    element: 'button',
    role: 'switch',
    dwell: '1450',
  })
  expect(metadata.detail).toContain('checkout-panel')
  expect(metadata.detail).toContain('depth')
  expect(metadata.env).toContain('Linux')
  expect(metadata.customSteps).toContain('opened-panel')
  expect(metadata.customSteps).toContain('saved-panel')

  expect(JSON.parse(await inspector.getByLabel('Raw JSON payload').innerText())).toEqual(RICH_EVENT)
}

function inspectors(page: Page): Locator {
  return page.locator('.event-payload')
}

export function describeFullEventData(published: PublishedStudio): void {
  describe('built Studio full event data', () => {
    it('previews event metadata and lazily opens the complete copyable payload', async () => {
      await withStudio(published, async (page) => {
        await openSection(page, 'Events')
        const row = eventRows(page).filter({ hasText: 'seeded-rich-source' })
        await row.waitFor()

        const summary = await row.innerText()
        expect(summary).toContain('seeded-rich-source')
        expect(summary).toContain('button')
        expect(summary).toContain('switch')
        expect(summary).toContain('+4 more metadata')
        expect(summary).toContain('24 fields')
        expect(summary).not.toContain('checkout-panel')

        const details = row.getByRole('button', { name: 'Details', exact: true })
        expect(await details.getAttribute('aria-expanded')).toBe('false')
        expect(await inspectors(page).count()).toBe(0)
        expect(await page.getByLabel('Raw JSON payload').count()).toBe(0)

        await details.click()
        const hide = row.getByRole('button', { name: 'Hide', exact: true })
        await hide.waitFor()
        expect(await hide.getAttribute('aria-expanded')).toBe('true')
        expect(await inspectors(page).count()).toBe(1)

        const inspector = inspectors(page)
        await expectFullPayload(inspector)
        const stored = await page.evaluate(() =>
          (JSON.parse(localStorage.getItem('foggle:events:v1') ?? '[]') as readonly { readonly id: string }[]).find(
            (event) => event.id === 'stored-rich-interaction',
          ),
        )
        expect(JSON.parse(await inspector.getByLabel('Raw JSON payload').innerText())).toEqual(stored)

        await inspector.getByRole('button', { name: 'Copy JSON' }).click()
        await inspector.getByRole('button', { name: 'Copied' }).waitFor()
        expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual(RICH_EVENT)

        await hide.click()
        await inspector.waitFor({ state: 'detached' })
        expect(await inspectors(page).count()).toBe(0)
        expect(await row.getByRole('button', { name: 'Details', exact: true }).getAttribute('aria-expanded')).toBe('false')
      })
    }, 60_000)

    it('opens the full payload from an Overview recent event', async () => {
      await withStudio(published, async (page) => {
        // Full rich autoTrack records live demo events on load. Overview shows
        // only the five newest events, so restore the seeded fixture and open
        // Overview before those live events push the seeded row off the list.
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.getByRole('navigation', { name: 'Studio sections' }).waitFor()
        await openSection(page, 'Overview')
        const recent = page.locator('section[aria-label="Recent events"]')
        const row = recent.getByRole('listitem').filter({ hasText: 'seeded-rich-source' })
        await row.waitFor()
        expect(await recent.locator('.event-payload').count()).toBe(0)

        const toggle = row.getByRole('button', { name: /^Event details/ })
        expect(await toggle.getAttribute('aria-expanded')).toBe('false')
        await toggle.click()

        await expectFullPayload(row.locator('.event-payload'))
        expect(await row.getByRole('button', { name: /^Hide event details/ }).getAttribute('aria-expanded')).toBe('true')
      })
    }, 60_000)

    it('keeps Global totals and drills down to filtered browser events that can be cleared', async () => {
      await withStudio(published, async (page) => {
        await openGlobalEvents(page)
        const summary = page.getByRole('region', { name: 'Event counts by kind' })
        expect(await summary.innerText()).toContain('100')
        expect(await summary.innerText()).toContain('40')
        expect(await summary.innerText()).toContain('60')
        const activity = page.getByRole('group', { name: 'Widget activity' })
        await activity.getByText('wallet.balance').waitFor()
        expect(await activity.innerText()).toContain('35')
        expect(await page.getByRole('button', { name: 'Open all events in this browser' }).isVisible()).toBe(true)
        expect(await page.getByText(/individual events stored by Foggle Cloud can’t be opened here yet/).isVisible()).toBe(true)
        expect(await activity.getByRole('button', { name: /^See this browser’s events for/ }).count()).toBe(2)

        await activity.getByRole('button', { name: 'See this browser’s events for Wallet balance' }).click()
        const filter = page.getByRole('status').filter({ hasText: 'Showing events for widget or slot' })
        await filter.waitFor()
        expect(await filter.innerText()).toContain('wallet.balance')
        await eventRows(page).filter({ hasText: 'seeded-rich-source' }).waitFor()
        const filteredRows = await eventRows(page).allInnerTexts()
        expect(filteredRows.length).toBe(2)
        expect(filteredRows.every((text) => text.includes('wallet.balance'))).toBe(true)
        expect(filteredRows.some((text) => text.includes('support-marker'))).toBe(false)

        await filter.getByRole('button', { name: 'Show all events' }).click()
        await filter.waitFor({ state: 'detached' })
        await eventRows(page).filter({ hasText: 'support-marker' }).waitFor()
        expect(await eventRows(page).filter({ hasText: 'seeded-rich-source' }).count()).toBe(1)
        expect(await eventRows(page).count()).toBeGreaterThan(2)

        await openGlobalEvents(page)
        await page.getByRole('button', { name: 'Open all events in this browser' }).click()
        await eventRows(page).filter({ hasText: 'support-marker' }).waitFor()
        expect(await page.getByRole('button', { name: 'Show all events' }).count()).toBe(0)
        expect(await eventRows(page).filter({ hasText: 'seeded-rich-source' }).count()).toBe(1)
      })
    }, 60_000)
  })
}
