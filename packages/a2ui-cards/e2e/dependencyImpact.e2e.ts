import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

declare global {
  interface Window {
    reportedViolations: Set<string>
  }
}

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, themes: ['dark', 'light'] },
  { name: 'mobile', width: 390, height: 844, themes: ['dark', 'light'] },
  { name: 'narrow', width: 320, height: 640, themes: ['dark', 'light'] },
]

async function openHarness(page: Page, query: string) {
  const problems = new Set<string>()
  page.on('console', (message) => { if (message.type() === 'error') problems.add(message.text()) })
  page.on('pageerror', (error) => problems.add(error.message))
  page.on('request', (request) => { if (new URL(request.url()).hostname !== '127.0.0.1') problems.add(request.url()) })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'reportedViolations', { value: new Set<string>() })
    document.addEventListener('securitypolicyviolation', (event) => window.reportedViolations.add(event.violatedDirective))
  })
  const response = await page.goto(`/dependency-impact-harness.html?${query}`)
  expect(response?.headers()['content-security-policy']).toBe("default-src 'none'; script-src 'self'; style-src 'self'")
  await expect(page.locator('.dependency-impact-card').first()).toBeVisible()
  return async () => [...problems, ...(await page.evaluate(() => [...window.reportedViolations]))]
}

function measure(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector('foggle-dependency-impact-card')!
    const root = card.shadowRoot!
    const box = (name: string) => root.querySelector(`.dependency-impact-${name}`)!.getBoundingClientRect()
    const surface = root.querySelector('.dependency-impact-card')!
    const edge = surface.getBoundingClientRect()
    const centerGap = (inner: DOMRect, outer: DOMRect) => Math.max(Math.abs(inner.x + inner.width / 2 - outer.x - outer.width / 2), Math.abs(inner.y + inner.height / 2 - outer.y - outer.height / 2))
    return {
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      escaping: [...document.querySelectorAll('foggle-dependency-impact-card')].flatMap((host) => {
        const bounds = host.getBoundingClientRect()
        return [...host.shadowRoot!.querySelectorAll('[class]')].filter((node) => {
          const rect = node.getBoundingClientRect()
          return rect.right > bounds.right + 0.5 || rect.left < bounds.left - 0.5 || (node instanceof HTMLElement && node.clientWidth > 1 && node.scrollWidth > node.clientWidth + 1 && !node.matches('.dependency-impact-visually-hidden, .dependency-impact-live-dot'))
        }).map((node) => node.getAttribute('class'))
      }),
      styled: root.querySelectorAll('[style], img').length,
      tile: [box('mark-tile').width, box('mark-tile').height],
      iconOffset: centerGap(box('mark-icon'), box('mark-tile')),
      gap: box('service-name').left - box('mark-tile').right,
      button: [box('send-to-agent-button').width, box('send-to-agent-button').height],
      cardWidth: edge.width,
      barStacked: box('bar').top >= box('row-detail').bottom,
      barShare: Math.round((box('bar-fill').width / box('bar').width) * 100),
      background: getComputedStyle(surface).backgroundColor,
      buttonBackground: getComputedStyle(root.querySelector('.dependency-impact-send-to-agent-button')!).backgroundColor,
      markers: [...root.querySelectorAll('.dependency-impact-severity-marker')].map((marker) => {
        const style = getComputedStyle(marker)
        return `${style.borderRadius}|${style.borderTopWidth}`
      }),
    }
  })
}

const SAMPLE_NAMES = ['plaid', 'stripe', 'fallback']

async function auditEachSample(page: Page, theme: string, names: readonly string[] = SAMPLE_NAMES): Promise<readonly string[]> {
  const [name, ...rest] = names
  if (!name) return []
  await page.goto(`/dependency-impact-harness.html?theme=${theme}&sample=${name}`)
  await expect(page.locator('.dependency-impact-card')).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).analyze()
  return [...violations.map((violation) => `${name}: ${violation.id}`), ...(await auditEachSample(page, theme, rest))]
}

VIEWPORTS.flatMap((viewport) => viewport.themes.map((theme) => ({ ...viewport, theme }))).forEach(({ name, width, height, theme }) => {
  test(`${name} ${theme} renders under strict CSP`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const problems = await openHarness(page, `theme=${theme}`)
    const metrics = await measure(page)
    expect(await problems()).toEqual([])
    expect(metrics.pageOverflow).toBe(0)
    expect(metrics.escaping).toEqual([])
    expect(metrics.styled).toBe(0)
    expect(metrics.tile).toEqual([28, 28])
    expect(metrics.iconOffset).toBeLessThan(0.5)
    expect(metrics.gap).toBe(10)
    expect(metrics.button[1]).toBeGreaterThanOrEqual(48)
    expect(metrics.button[0]).toBe(metrics.cardWidth - 42)
    expect(metrics.barStacked).toBe(name !== 'desktop')
    expect(metrics.barShare).toBe(82)
    expect(metrics.background).toBe(theme === 'dark' ? 'rgb(17, 19, 24)' : 'rgb(255, 255, 255)')
    expect(metrics.buttonBackground).toBe('rgba(0, 0, 0, 0)')
    expect(new Set(metrics.markers).size).toBe(3)
    expect(await auditEachSample(page, theme)).toEqual([])
  })
})

test('stops the live pulse for reduced motion and sends to the agent', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const problems = await openHarness(page, 'sample=plaid')
  expect(await page.locator('.dependency-impact-live-dot').evaluate((dot) => getComputedStyle(dot, '::after').animationName)).toBe('none')
  await expect(page.getByRole('button', { name: 'Copy prompt for your AI' })).toHaveCount(0)
  await page.evaluate(() => {
    const recorded: unknown[] = []
    Object.assign(window, { recordedDependencyActions: recorded })
    document.addEventListener('foggle-action', (event) => {
      recorded.push((event as CustomEvent).detail)
    })
  })
  await page.getByRole('button', { name: 'Send to agent' }).click()
  await expect(page.getByRole('button', { name: 'Send to agent' })).toBeVisible()
  const recorded = await page.evaluate(() => (window as Window & { recordedDependencyActions?: readonly { actionId: string }[] }).recordedDependencyActions ?? [])
  expect(recorded.map((detail) => detail.actionId)).toEqual(['send_to_agent'])
  expect(await problems()).toEqual([])
})
