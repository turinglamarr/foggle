import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const VIEWPORTS = [
  ['desktop', { width: 1280, height: 820 }],
  ['mobile', { width: 390, height: 844 }],
] as const

const THEMES = ['light', 'dark'] as const

const ALL_STATES = ['active', 'loading', 'empty', 'privacy-floor', 'error', 'no-messaging'] as const

async function openHarness(page: Page, query: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(`/performance-opportunities-harness.html?${query}`)
  await page.waitForSelector('foggle-performance-opportunities-card')
  await page.evaluate(() => document.fonts.ready)
  return () => errors
}

VIEWPORTS.forEach(([viewportName, viewport]) => {
  THEMES.forEach((theme) => {
    test(`renders Direction A active card cleanly on ${viewportName} (${theme})`, async ({ page }) => {
      await page.setViewportSize(viewport)
      const errors = await openHarness(page, `theme=${theme}&state=active`)

      const metrics = await page.evaluate(() => {
        const card = document.querySelector('foggle-performance-opportunities-card')!
        const shadow = card.shadowRoot!
        const surface = shadow.querySelector('.foggle-card') as HTMLElement
        const button = shadow.querySelector('button[data-primary-cta="true"]') as HTMLButtonElement
        const focalRows = shadow.querySelectorAll('[data-focal-row="true"]').length
        const nonFocalRows = shadow.querySelectorAll('[data-focal-row="false"]').length
        const rowHeights = [...shadow.querySelectorAll('.opportunity-row')].map(
          (row) => row.getBoundingClientRect().height,
        )
        const surfaceStyle = getComputedStyle(surface)
        const buttonStyle = getComputedStyle(button)
        return {
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          cardWidth: Math.round(surface.getBoundingClientRect().width),
          buttonHeight: Math.round(button.getBoundingClientRect().height),
          buttonBackground: buttonStyle.backgroundColor,
          cardBackground: surfaceStyle.backgroundColor,
          focalRows,
          nonFocalRows,
          minimumRowHeight: Math.min(...rowHeights),
          text: shadow.textContent ?? '',
        }
      })

      expect(errors()).toEqual([])
      expect(metrics.pageOverflow).toBe(0)
      expect(metrics.cardWidth).toBe(viewportName === 'desktop' ? 460 : 358)
      expect(metrics.buttonHeight).toBe(48)
      expect(metrics.buttonBackground).toBe(theme === 'light' ? 'rgb(49, 55, 68)' : 'rgb(42, 47, 58)')
      expect(metrics.cardBackground).toBe(theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(20, 23, 28)')
      expect(metrics.focalRows).toBe(1)
      expect(metrics.nonFocalRows).toBe(2)
      expect(metrics.minimumRowHeight).toBeGreaterThanOrEqual(52)
      expect(metrics.text).not.toMatch(/copy prompt|helpful|load_ms|render_ms|dwell_ms/i)

      const axe = await new AxeBuilder({ page }).analyze()
      expect(axe.violations).toEqual([])
    })
  })
})

test('renders all 6 states with accessible markup and zero violations in light and dark', async ({ page }) => {
  for (const theme of THEMES) {
    const errors = await openHarness(page, `theme=${theme}&state=all`)
    for (const stateName of ALL_STATES) {
      const card = page.locator(`foggle-performance-opportunities-card[data-sample="${stateName}"]`)
      await expect(card).toBeVisible()
      const buttonCount = await card.evaluate((element) => element.shadowRoot?.querySelectorAll('button').length ?? 0)
      const expectedButtons = stateName === 'active' || stateName === 'error' ? 1 : 0
      expect(buttonCount).toBe(expectedButtons)
    }
    const axe = await new AxeBuilder({ page }).analyze()
    expect(axe.violations).toEqual([])
    expect(errors()).toEqual([])
  }
})

test('supports keyboard focus, reduced motion, and emits send_to_agent on trusted click', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors = await openHarness(page, 'theme=light&state=active')
  await page.evaluate(() => {
    const recorded: unknown[] = []
    Object.assign(window, { recordedPerformanceActions: recorded })
    document.addEventListener('foggle-action', (event) => {
      recorded.push((event as CustomEvent).detail)
    })
  })

  const button = page.getByRole('button', { name: 'Send to agent' })
  await button.focus()
  await expect(button).toBeFocused()
  await button.click()

  const recorded = await page.evaluate(
    () => (window as Window & { recordedPerformanceActions?: readonly { actionId: string; payload: Record<string, unknown> }[] }).recordedPerformanceActions ?? [],
  )
  expect(recorded.length).toBe(1)
  expect(recorded[0]?.actionId).toBe('send_to_agent')
  expect(recorded[0]?.payload.projectIdentifier).toBe('proj-8f42b1c0-3a2d-4c11-9e12-foggle000001')
  expect(recorded[0]?.payload.targetSurfaceHierarchy).toBe('store/checkout')
  expect(errors()).toEqual([])
})
