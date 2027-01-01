import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

type Envelope = Readonly<Record<string, unknown>>
type HarnessVector = { readonly name: string; readonly input?: Envelope; readonly expectOk: boolean; readonly failureCodes: readonly string[] }

declare global {
  interface Window {
    showDynamicSurface: (input: unknown) => Promise<boolean>
    dynamicSurfaceVectors: readonly HarnessVector[]
    observedProblems: Set<string>
    observedWarnings: Map<number, readonly unknown[]>
    recordedSendToAgent: readonly { readonly actionId: string; readonly message: string }[]
  }
}

const SITE_POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
const CANARY = 'canary-payload'
const SAMPLES = ['cohort_comparison recipe', 'anomaly_timeline recipe', 'multi_metric_side_by_side recipe', 'filtered_journey_slice recipe', 'all eight read-only primitives']
const HOSTILE_MARKDOWN = [
  `**Comparison ${CANARY}**`,
  '[click](javascript:alert(1)) ![pixel](https://example.com/p.png) https://example.com www.example.com',
  '<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">open</a><iframe src="https://example.com"></iframe><style>p { color: red }</style>',
  '| Group | Events |',
  '| --- | --- |',
  '| `a \\| 999` | 9 events |',
  '| `[go](javascript:alert(1))` | 4 events |',
].join('\n')

function installProbes(canary: string) {
  const problems = new Set<string>()
  const warnings = new Map<number, readonly unknown[]>()
  Object.assign(window, { observedProblems: problems, observedWarnings: warnings })
  window.console.warn = (...values: unknown[]) => void warnings.set(warnings.size, values)
  document.addEventListener('securitypolicyviolation', (event) => problems.add(`csp ${event.violatedDirective}`))
  document.addEventListener('a2ui-action', () => problems.add('a2ui-action'), true)
  Object.defineProperty(document, 'execCommand', { value: () => problems.add('execCommand') })
  // Lit compiles its static templates through innerHTML on a <template>; anything else is a sink.
  const watchSetter = (owner: object, property: string) => {
    const descriptor = Object.getOwnPropertyDescriptor(owner, property)!
    Object.defineProperty(owner, property, {
      ...descriptor,
      set(this: Node, value: string) {
        if (!(this instanceof HTMLTemplateElement) || String(value).includes(canary)) problems.add(property)
        descriptor.set!.call(this, value)
      },
    })
  }
  watchSetter(Element.prototype, 'innerHTML')
  watchSetter(Element.prototype, 'outerHTML')
  watchSetter(ShadowRoot.prototype, 'innerHTML')
  Object.defineProperty(Element.prototype, 'insertAdjacentHTML', { value: () => problems.add('insertAdjacentHTML') })
}

async function openHarness(page: Page, query = '') {
  const consoleErrors = new Set<string>()
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.add(message.text()) })
  page.on('pageerror', (error) => consoleErrors.add(error.message))
  page.on('request', (request) => { if (new URL(request.url()).hostname !== '127.0.0.1') consoleErrors.add(request.url()) })
  await page.addInitScript(installProbes, CANARY)
  const response = await page.goto(`/dynamic-surface-harness.html?${query}`)
  expect(response?.headers()['content-security-policy']).toBe(SITE_POLICY)
  await expect(page.locator('body[data-harness-ready]')).toBeAttached()
  return async () => [...consoleErrors, ...(await page.evaluate(() => {
    const deepQuery = (root: ParentNode, selector: string): Element[] => {
      const descendants = [...root.querySelectorAll('*')].flatMap((node) => (node.shadowRoot ? deepQuery(node.shadowRoot, selector) : []))
      return [...root.querySelectorAll(selector), ...descendants]
    }
    const forbidden = deepQuery(document, '[style], style, [role="alert"], img, iframe, a, a2ui-button, input').map((node) => `forbidden ${node.localName}`)
    return [...window.observedProblems, ...forbidden]
  }))]
}

const show = (page: Page, extraFields: Envelope) => page.evaluate((fields) => window.showDynamicSurface({ ...window.dynamicSurfaceVectors[0]!.input, ...fields }), extraFields)
const showSample = (page: Page, name: string) => page.evaluate((wanted) => window.showDynamicSurface(window.dynamicSurfaceVectors.find((vector) => vector.name === wanted)!.input), name)
const sendToAgentButton = (page: Page) => page.getByRole('button', { name: 'Send to agent' })
const axeViolations = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)

async function auditSamples(page: Page, [name, ...rest]: readonly string[]): Promise<readonly string[]> {
  if (name === undefined) return []
  await showSample(page, name)
  const found = (await axeViolations(page)).map((id) => `${name}: ${id}`)
  return [...found, ...(await auditSamples(page, rest))]
}

[{ width: 1280, height: 900 }, { width: 390, height: 844 }].flatMap((viewport) => ['dark', 'light'].map((theme) => ({ viewport, theme }))).forEach(({ viewport, theme }) => {
  test(`renders every layout accessibly at ${viewport.width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const problems = await openHarness(page, `theme=${theme}`)
    await expect(sendToAgentButton(page)).toHaveCount(4)
    await expect(page.getByRole('button', { name: 'Copy prompt for your AI' })).toHaveCount(0)
    await expect(page.locator('foggle-dynamic-surface button')).toHaveCount(4)
    await expect(page.locator('.card-surface').first()).toHaveCSS('background-color', theme === 'dark' ? 'rgb(17, 19, 24)' : 'rgb(255, 255, 255)')
    expect((await sendToAgentButton(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(48)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    expect(await page.locator('.card-surface').evaluateAll((cards) => cards.filter((card) => card.scrollWidth > card.clientWidth).length)).toBe(0)
    expect(await auditSamples(page, SAMPLES)).toEqual([])
    await show(page, { envelopeVersion: '0' })
    expect(await axeViolations(page)).toEqual([])
    expect(await problems()).toEqual([])
  })
})

test('keeps long unbroken text inside a narrow card', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const problems = await openHarness(page)
  const long = 'w'.repeat(200)
  await page.evaluate((text) => {
    const input = window.dynamicSurfaceVectors[1]!.input!
    const [message] = input.messages as { createSurface: { components: Envelope[] } }[]
    const components = message!.createSurface.components.map((component) => ('text' in component ? { ...component, text } : component))
    return window.showDynamicSurface({ ...input, messages: [{ ...message, createSurface: { ...message!.createSurface, components } }] })
  }, long)
  expect(await page.locator('.card-surface').evaluate((card) => card.scrollWidth - card.clientWidth)).toBe(0)
  expect(await problems()).toEqual([])
})

test('keyboard focus follows reading order and switches tabs', async ({ page }) => {
  await openHarness(page, 'sample=all eight read-only primitives')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('tab', { name: 'One' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Two' })).toBeFocused()
  await expect(page.getByRole('tabpanel')).toHaveText('First item')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('tabpanel')).toBeFocused()
})

test('sends to the agent on a trusted click and never copies or reveals a prompt box', async ({ page }) => {
  const problems = await openHarness(page)
  await show(page, { copyPromptText: `Explain ${CANARY}` })
  await expect(page.getByRole('button', { name: 'Copy prompt for your AI' })).toHaveCount(0)
  await sendToAgentButton(page).click()
  const recorded = await page.evaluate(() => window.recordedSendToAgent)
  expect(recorded).toHaveLength(1)
  expect(recorded[0]?.actionId).toBe('send_to_agent')
  expect(recorded[0]?.message).toContain('Investigate this Foggle card.')
  await expect(page.getByRole('textbox', { name: 'Prompt for your AI' })).toHaveCount(0)
  await expect(page.locator('textarea')).toHaveCount(0)
  expect(await axeViolations(page)).toEqual([])
  expect(await problems()).toEqual([])
})

test('keeps a hostile prompt string from creating a copy box or HTML sink', async ({ page }) => {
  const problems = await openHarness(page)
  const hostile = `</textarea><img src=x onerror=alert(1)> ${CANARY}`
  await show(page, { copyPromptText: hostile })
  await sendToAgentButton(page).click()
  await expect(page.getByRole('textbox', { name: 'Prompt for your AI' })).toHaveCount(0)
  await expect(page.locator('textarea, img')).toHaveCount(0)
  expect(await page.evaluate(() => window.recordedSendToAgent.map((request) => request.actionId))).toEqual(['send_to_agent'])
  expect(await axeViolations(page)).toEqual([])
  expect(await problems()).toEqual([])
})

test('omits the footer for absent or adversarial prompt text', async ({ page }) => {
  const problems = await openHarness(page)
  const rendered = await page.evaluate(async (values) => values.reduce(async (previous, copyPromptText) => {
    const counts = await previous
    await window.showDynamicSurface({ ...window.dynamicSurfaceVectors[0]!.input, copyPromptText })
    const root = document.querySelector('foggle-dynamic-surface')!.shadowRoot!
    return [...counts, [root.querySelectorAll('.dynamic-surface-body').length, root.querySelectorAll('footer, button').length].join('/')]
  }, Promise.resolve<string[]>([])), [null, '', 7, { text: 'x' }, 'x'.repeat(1025), 'é'.repeat(513), 'one\ntwo', 'a\u0000b', 'a\u0085b', 'a\u202eb', 'a\u2067b', 'a\u200bb', 'a\ufeffb', 'run ${openUrl("https://example.com")}'])
  expect(new Set(rendered)).toEqual(new Set(['1/0']))
  expect(await problems()).toEqual([])
})

test('every shared rejection shows a fallback and logs only its code', async ({ page }) => {
  const problems = await openHarness(page)
  const mismatches = await page.evaluate(async () => {
    const rejected = window.dynamicSurfaceVectors.filter((vector) => !vector.expectOk)
    return rejected.reduce(async (previous, vector) => {
      const found = await previous
      await window.showDynamicSurface(vector.input)
      const root = document.querySelector('foggle-dynamic-surface')!.shadowRoot!
      const expected = JSON.stringify([{ event: 'dynamic_a2ui_surface_rejected', failureCodes: vector.failureCodes }])
      const logged = JSON.stringify([...window.observedWarnings.values()].at(-1))
      const shown = (root.querySelector('[role="status"]')?.textContent ?? '').trim() !== '' && root.querySelector('footer, [role="alert"]') === null
      return shown && logged === expected ? found : [...found, vector.name]
    }, Promise.resolve<string[]>([]))
  })
  expect(mismatches).toEqual([])
  expect(await problems()).toEqual([])
})

test('renders hostile GFM fallback as inert text', async ({ page }) => {
  const problems = await openHarness(page)
  await show(page, { surfaceId: `untrusted-${CANARY}`, envelopeVersion: '0', fallbackMarkdown: HOSTILE_MARKDOWN })
  const fallback = page.getByRole('status')
  await expect(fallback.locator('strong')).toHaveText(`Comparison ${CANARY}`)
  await expect(fallback.locator('code')).toHaveCount(2)
  await expect(fallback.locator('code').nth(1)).toHaveText('[go](javascript:alert(1))')
  const tags = await fallback.evaluate((node) => [...node.querySelectorAll('*')].map((child) => child.localName))
  expect(tags.filter((tag) => !['strong', 'code', 'br'].includes(tag))).toEqual([])
  expect(await page.evaluate(() => [...window.observedWarnings.values()])).toEqual([[{ event: 'dynamic_a2ui_surface_rejected', failureCodes: ['unsupported_version'] }]])
  await show(page, { envelopeVersion: '0', fallbackMarkdown: '\n'.repeat(30_000) })
  await expect(fallback).toHaveText('This answer is shown as text.')
  expect(await problems()).toEqual([])
})

test('shows angle-bracket labels as literal text without running them', async ({ page }) => {
  const problems = await openHarness(page)
  const dialogs = new Set<string>()
  page.on('dialog', (dialog) => { dialogs.add(dialog.message()); void dialog.dismiss() })
  const label = `latency <p95> Array<string> <script>alert(1)</script><img src=x onerror=alert(1)> ${CANARY}`
  await page.evaluate((text) => {
    const input = window.dynamicSurfaceVectors[0]!.input!
    const [message] = input.messages as { createSurface: Envelope }[]
    return window.showDynamicSurface({ ...input, messages: [{ ...message, createSurface: { ...message!.createSurface, components: [{ id: 'root', component: 'Text', text }] } }] })
  }, label)
  await expect(page.locator('.dynamic-surface-text')).toHaveText(label)
  await expect(page.locator('.dynamic-surface-text *')).toHaveCount(0)
  await show(page, { envelopeVersion: '0', fallbackMarkdown: `${label}\n| \`checkout<a\` | 120 events |\n| \`>\` | 40 events |` })
  const fallback = page.getByRole('status')
  await expect(fallback).toContainText(label)
  await expect(fallback.locator('code')).toHaveText(['checkout<a', '>'])
  await expect(fallback.locator('script, img')).toHaveCount(0)
  expect([...dialogs]).toEqual([])
  expect(await problems()).toEqual([])
})
