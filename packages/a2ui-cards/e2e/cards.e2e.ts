import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const ARTIFACTS = '/opt/cursor/artifacts'
mkdirSync(ARTIFACTS, { recursive: true })

const CARD_TAGS = [
  'foggle-conformance-card',
  'foggle-highlights-card',
  'foggle-path-card',
  'foggle-entitlement-card',
] as const

const STILLS = [
  { name: 'chat-host-dark-520', query: 'chat-dark-520', width: 640, height: 1800 },
  { name: 'chat-host-light-520', query: 'chat-light-520', width: 640, height: 1800 },
  { name: 'chat-host-mobile-340-dark', query: 'chat-dark-340', width: 420, height: 1800 },
  { name: 'card-states-sheet-dark', query: 'states', width: 1140, height: 1200 },
  { name: 'golf-putting-greens', query: 'golf', width: 640, height: 2200 },
  { name: 'factory-shift2-stalls', query: 'factory', width: 640, height: 2200 },
  { name: 'agri-missed-irrigation', query: 'agri', width: 640, height: 2200 },
  { name: 'approval-dark-520', query: 'approval-dark-520', width: 640, height: 1400 },
  { name: 'approval-dark-340', query: 'approval-dark-340', width: 420, height: 1600 },
  { name: 'approval-light-520', query: 'approval-light-520', width: 640, height: 1400 },
  { name: 'approval-states-sheet', query: 'states', width: 1140, height: 1800 },
  { name: 'golf-340', query: 'golf-340', width: 420, height: 2200 },
  { name: 'approval-1280', query: 'approval-1280', width: 1400, height: 1400 },
] as const

test('renders Flow v2 cards, keeps CTAs labeled, and reports zero axe violations', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1800 })
  await page.goto('/?view=chat-dark-520')
  await expect(page.locator('foggle-conformance-card')).toHaveCount(1)
  await expect(page.locator('foggle-highlights-card')).toHaveCount(1)
  await expect(page.locator('foggle-path-card')).toHaveCount(1)
  await expect(page.locator('foggle-entitlement-card')).toHaveCount(1)
  await expect(page.locator('foggle-conformance-card')).toContainText('Your product is fast and healthy')
  await expect(page.locator('foggle-path-card')).toContainText('Most common path')
  await expect(page.locator('foggle-path-card')).not.toContainText('AI Helper')
  await expect(page.locator('foggle-path-card')).not.toContainText('Copy prompt for your AI')
  await expect(page.locator('input')).toHaveCount(0)

  const unlabeled = await page.locator('button, a.btn-primary, a.btn-secondary').evaluateAll((nodes) =>
    nodes.filter((node) => {
      const label = node.getAttribute('aria-label') ?? node.textContent ?? ''
      return label.trim() === ''
    }).length,
  )
  expect(unlabeled).toBe(0)

  const accessibility = await new AxeBuilder({ page }).analyze()
  expect(accessibility.violations).toEqual([])
})

test('uses adoptedStyleSheets, 48px primary CTAs, AI copy, and no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1800 })
  await page.goto('/?view=chat-dark-520')
  const metrics = await page.evaluate((tags) => {
    return tags.map((tag) => {
      const host = document.querySelector(tag)
      const root = host?.shadowRoot
      const primary = root?.querySelector('[data-primary-cta="true"]') as HTMLElement | null
      const card = (root?.querySelector('.card-editorial, .card-surface') ?? host) as HTMLElement | null
      return {
        tag,
        sheets: root?.adoptedStyleSheets.length ?? 0,
        primaryHeight: primary?.getBoundingClientRect().height ?? 0,
        hasPrimary: primary !== null,
        overflow: card === null ? 1 : card.scrollWidth - card.clientWidth,
        text: root?.textContent ?? '',
        inlineStyles: root === null || root === undefined ? 1 : root.querySelectorAll('[style]').length,
      }
    })
  }, CARD_TAGS)
  metrics.forEach((row) => {
    expect(row.sheets).toBeGreaterThan(0)
    expect(row.overflow).toBeLessThanOrEqual(0)
    expect(row.inlineStyles).toBe(0)
    expect(row.text).not.toMatch(/(^|[^A-Za-z])SI([^A-Za-z]|$)/)
    if (row.hasPrimary) expect(row.primaryHeight).toBeGreaterThanOrEqual(48)
  })
  expect(metrics.find((row) => row.tag === 'foggle-path-card')?.text).toContain('Most common path')
  expect(metrics.some((row) => /AI Helper|Copy prompt for your AI|Ask anything about your visitors/.test(row.text))).toBe(false)

  await page.goto('/?view=chat-dark-340')
  const mobileOverflow = await page.evaluate((tags) => {
    return tags.map((tag) => {
      const host = document.querySelector(tag)
      const card = (host?.shadowRoot?.querySelector('.card-editorial, .card-surface') ?? host) as HTMLElement | null
      return card === null ? 1 : card.scrollWidth - card.clientWidth
    })
  }, CARD_TAGS)
  mobileOverflow.forEach((delta) => expect(delta).toBeLessThanOrEqual(0))
})

test('keeps dark cards dark when the OS prefers light', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 800, height: 1800 })
  await page.goto('/?view=chat-dark-520')
  const background = await page.locator('foggle-conformance-card').evaluate((node) => {
    const card = node.shadowRoot?.querySelector('.card-editorial')
    return card === null || card === undefined ? '' : getComputedStyle(card).backgroundColor
  })
  expect(background).toBe('rgb(17, 19, 24)')
  await page.goto('/?view=approval-dark-520')
  const approvalBackground = await page.locator('foggle-property-approval-card').evaluate((node) => {
    const card = node.shadowRoot?.querySelector('.card-editorial')
    return card === null || card === undefined ? '' : getComputedStyle(card).backgroundColor
  })
  expect(approvalBackground).toBe('rgb(17, 19, 24)')
  await page.screenshot({ path: `${ARTIFACTS}/dark-host-os-light.png`, fullPage: true })
  await page.screenshot({ path: `${ARTIFACTS}/approval-dark-host-os-light.png`, fullPage: true })
})

test('wraps KPI labels at 340px and keeps 520px status dots spaced', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 1800 })
  await page.goto('/?view=chat-dark-340')
  const kpi = await page.locator('foggle-conformance-card').evaluate((node) => {
    const label = node.shadowRoot?.querySelector('.kpi-lbl')
    if (label === null || label === undefined) return { whiteSpace: '', height: 0 }
    return { whiteSpace: getComputedStyle(label).whiteSpace, height: label.getBoundingClientRect().height }
  })
  expect(kpi.whiteSpace).not.toBe('nowrap')
  expect(kpi.height).toBeGreaterThan(0)
  await page.screenshot({ path: `${ARTIFACTS}/kpi-wrap-340.png`, fullPage: true })

  await page.setViewportSize({ width: 800, height: 1800 })
  await page.goto('/?view=chat-dark-520')
  const dots = await page.locator('foggle-highlights-card').evaluate((node) => {
    return [...(node.shadowRoot?.querySelectorAll('.hl-status') ?? [])].map((status) => {
      const dot = status.querySelector('.dot')
      const box = status.getBoundingClientRect()
      const dotBox = dot?.getBoundingClientRect()
      return {
        gap: dotBox === undefined ? 0 : box.right - dotBox.right,
        background: dot === null || dot === undefined ? '' : getComputedStyle(dot).backgroundColor,
      }
    })
  })
  expect(dots.length).toBeGreaterThan(0)
  dots.forEach((dot) => {
    expect(dot.gap).toBeGreaterThan(8)
    expect(dot.background).not.toBe('rgba(0, 0, 0, 0)')
  })
  await page.screenshot({ path: `${ARTIFACTS}/dot-spacing-520.png`, fullPage: true })
})

test('keeps loading skeletons within 0px of populated height at 520px', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 2000 })
  await page.goto('/?view=chat-dark-520')
  for (const tag of CARD_TAGS) {
    const populated = await page.locator(tag).evaluate((node) => node.getBoundingClientRect().height)
    await page.locator(tag).evaluate(async (node) => {
      node.setAttribute('state', 'loading')
      await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    })
    const loading = await page.locator(tag).evaluate((node) => node.getBoundingClientRect().height)
    expect(Math.abs(loading - populated), `${tag} populated ${populated} loading ${loading}`).toBeLessThanOrEqual(1)
  }

  await page.goto('/?view=golf')
  for (const tag of ['foggle-conformance-card', 'foggle-highlights-card', 'foggle-path-card'] as const) {
    const populated = await page.locator(tag).evaluate((node) => node.getBoundingClientRect().height)
    await page.locator(tag).evaluate(async (node) => {
      node.setAttribute('state', 'loading')
      await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
    })
    const loading = await page.locator(tag).evaluate((node) => node.getBoundingClientRect().height)
    expect(Math.abs(loading - populated), `${tag} golf populated ${populated} loading ${loading}`).toBeLessThanOrEqual(1)
  }
})

test('renders Image fit variants and Flow cards with zero CSP violations', async ({ page }) => {
  const violations: string[] = []
  await page.addInitScript(() => {
    const recorded: string[] = []
    ;(window as Window & { __cspViolations?: string[] }).__cspViolations = recorded
    document.addEventListener('securitypolicyviolation', (event) => {
      recorded.push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy|CSP/i.test(message.text())) {
      violations.push(message.text())
    }
  })
  await page.setViewportSize({ width: 800, height: 2000 })
  await page.goto('/?view=security')
  await expect(page.locator('a2ui-image')).toHaveCount(5)
  await expect(page.locator('foggle-conformance-card')).toHaveCount(1)
  await expect(page.locator('foggle-highlights-card')).toHaveCount(1)
  await expect(page.locator('foggle-path-card')).toHaveCount(1)
  await expect(page.locator('foggle-entitlement-card')).toHaveCount(1)
  const inlineStyles = await page.evaluate(() => {
    const hosts = [...document.querySelectorAll('*')]
    const fromLight = hosts.filter((node) => node.hasAttribute('style')).length
    const fromShadow = hosts.reduce((total, node) => {
      const root = node.shadowRoot
      if (root === null) return total
      return total + [...root.querySelectorAll('[style]')].length
    }, 0)
    return fromLight + fromShadow
  })
  expect(inlineStyles).toBe(0)
  const recorded = await page.evaluate(() => (window as Window & { __cspViolations?: string[] }).__cspViolations ?? [])
  expect(recorded).toEqual([])
  expect(violations).toEqual([])
})

test('blocks programmatic openUrl clicks and opens exactly once on a trusted click', async ({ page }) => {
  await page.addInitScript(() => {
    const opened: string[] = []
    ;(window as Window & { __openedUrls?: string[] }).__openedUrls = opened
    window.open = ((url?: string | URL) => {
      opened.push(String(url ?? ''))
      return null
    }) as typeof window.open
  })
  await page.goto('/?view=openurl')
  const host = page.locator('a2ui-button')
  await expect(host).toHaveCount(1)
  await host.evaluate((node) => {
    const button = node.shadowRoot?.querySelector('button')
    button?.click()
  })
  expect(await page.evaluate(() => (window as Window & { __openedUrls?: string[] }).__openedUrls ?? [])).toEqual([])
  await page.getByRole('button', { name: 'Open docs' }).click()
  expect(await page.evaluate(() => (window as Window & { __openedUrls?: string[] }).__openedUrls ?? [])).toEqual([
    'https://example.com/docs',
  ])
})

test('renders golf, factory, and agriculture cards with zero axe violations and no web copy', async ({ page }) => {
  const views = [
    { query: 'golf', marker: 'Putting greens drop-off' },
    { query: 'factory', marker: 'Shift 2 stall breakdown' },
    { query: 'agri', marker: 'Missed irrigation summary' },
  ] as const
  for (const view of views) {
    await page.setViewportSize({ width: 800, height: 2200 })
    await page.goto(`/?view=${view.query}`)
    await expect(page.locator('foggle-conformance-card')).toContainText(view.marker)
    await expect(page.locator('foggle-conformance-card')).not.toContainText('Golden Path')
    await expect(page.locator('foggle-path-card')).not.toContainText('Most common path')
    await expect(page.locator('foggle-highlights-card')).not.toContainText('What stood out today')
    const inlineStyles = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll('*')]
      const fromLight = hosts.filter((node) => node.hasAttribute('style')).length
      const fromShadow = hosts.reduce((total, node) => {
        const root = node.shadowRoot
        if (root === null) return total
        return total + [...root.querySelectorAll('[style]')].length
      }, 0)
      return fromLight + fromShadow
    })
    expect(inlineStyles).toBe(0)
    const accessibility = await new AxeBuilder({ page }).analyze()
    expect(accessibility.violations).toEqual([])
  }
})

test('shows the path-card Send to agent CTA on desktop and mobile with axe and 48px height', async ({ page }) => {
  const views = [
    { query: 'path-cta-520', width: 800 },
    { query: 'path-cta-340', width: 420 },
    { query: 'path-cta-empty', width: 800 },
  ] as const
  for (const view of views) {
    await page.setViewportSize({ width: view.width, height: 1200 })
    await page.goto(`/?view=${view.query}`)
    const card = page.locator('foggle-path-card')
    await expect(card).toHaveCount(1)
    await expect(card).not.toContainText('Copy prompt for your AI')
    const button = card.getByRole('button', { name: 'Send to agent' })
    await expect(button).toBeVisible()
    const height = await button.evaluate((node) => node.getBoundingClientRect().height)
    expect(height).toBeGreaterThanOrEqual(48)
    if (view.query === 'path-cta-empty') {
      const primaryCount = await card.evaluate(
        (node) => node.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length ?? 0,
      )
      expect(primaryCount).toBe(1)
    }
    await page.evaluate(() => {
      const recorded: unknown[] = []
      Object.assign(window, { recordedPathActions: recorded })
      document.addEventListener('foggle-action', (event) => {
        recorded.push((event as CustomEvent).detail)
      })
    })
    await button.click()
    await expect(button).toHaveText('Send to agent')
    const recorded = await page.evaluate(() => (window as Window & { recordedPathActions?: readonly { actionId: string }[] }).recordedPathActions ?? [])
    expect(recorded.map((detail) => detail.actionId)).toEqual(['send_to_agent'])
    const accessibility = await new AxeBuilder({ page }).analyze()
    expect(accessibility.violations).toEqual([])
  }
})

test('keeps path-card loading height within 0px of populated when aiPrompt is set', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1200 })
  await page.goto('/?view=path-cta-520')
  const populated = await page.locator('foggle-path-card').evaluate((node) => node.getBoundingClientRect().height)
  await page.locator('foggle-path-card').evaluate(async (node) => {
    node.setAttribute('state', 'loading')
    await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
  })
  const loading = await page.locator('foggle-path-card').evaluate((node) => {
    const skeleton = node.shadowRoot?.querySelector('.skel-h-48')
    return {
      height: node.getBoundingClientRect().height,
      skeletonHeight: skeleton === null || skeleton === undefined ? 0 : skeleton.getBoundingClientRect().height,
    }
  })
  expect(loading.skeletonHeight).toBeGreaterThanOrEqual(48)
  expect(Math.abs(loading.height - populated)).toBeLessThanOrEqual(1)
})

test('renders the approval card with axe, tap targets, and no inline styles', async ({ page }) => {
  const views = [
    { query: 'approval-dark-520', width: 800 },
    { query: 'approval-light-520', width: 800 },
    { query: 'approval-dark-340', width: 420 },
    { query: 'approval-1280', width: 1400 },
  ] as const
  for (const view of views) {
    await page.setViewportSize({ width: view.width, height: 1600 })
    await page.goto(`/?view=${view.query}`)
    await expect(page.locator('foggle-property-approval-card')).toHaveCount(1)
    const metrics = await page.locator('foggle-property-approval-card').evaluate((node) => {
      const root = node.shadowRoot
      const buttons = [...(root?.querySelectorAll('button') ?? [])]
      return {
        inlineStyles: root === null || root === undefined ? 1 : root.querySelectorAll('[style]').length,
        minTap: buttons.reduce((min, button) => Math.min(min, button.getBoundingClientRect().height), 999),
        overflow: ((root?.querySelector('.card-editorial, .card-surface') as HTMLElement | null)?.scrollWidth ?? 0)
          - ((root?.querySelector('.card-editorial, .card-surface') as HTMLElement | null)?.clientWidth ?? 0),
      }
    })
    expect(metrics.inlineStyles).toBe(0)
    expect(metrics.minTap).toBeGreaterThanOrEqual(44)
    expect(metrics.overflow).toBeLessThanOrEqual(0)
    const accessibility = await new AxeBuilder({ page }).analyze()
    expect(accessibility.violations).toEqual([])
  }
})

test('matches approval and 340px breakdown skeletons and centers the score ring', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 2200 })
  await page.goto('/?view=golf-340')
  const golfers = await page.locator('foggle-conformance-card').evaluate((node) => {
    const labels = [...(node.shadowRoot?.querySelectorAll('.kpi-lbl') ?? [])]
    const golfersLabel = labels.find((label) => (label.textContent ?? '').includes('golfers'))
    const card = node.shadowRoot?.querySelector('.card-editorial, .card-surface') as HTMLElement | null
    return {
      wrap: golfersLabel === undefined ? '' : getComputedStyle(golfersLabel).overflowWrap,
      text: golfersLabel?.textContent ?? '',
      rects: golfersLabel?.getClientRects().length ?? 0,
      labelOverflow: golfersLabel === undefined ? 1 : golfersLabel.scrollWidth - golfersLabel.clientWidth,
      cardOverflow: card === null ? 1 : card.scrollWidth - card.clientWidth,
    }
  })
  expect(golfers.text).toContain('golfers')
  expect(golfers.wrap).toBe('break-word')
  expect(golfers.rects).toBe(1)
  expect(golfers.labelOverflow).toBeLessThanOrEqual(0)
  expect(golfers.cardOverflow).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `${ARTIFACTS}/golf-340.png`, fullPage: true })

  const ring = await page.locator('foggle-conformance-card').evaluate((node) => {
    const svg = node.shadowRoot?.querySelector('.score-ring')
    const panel = node.shadowRoot?.querySelector('.gp-panel')
    if (svg === null || svg === undefined || panel === null || panel === undefined) return { delta: 999 }
    const ringBox = svg.getBoundingClientRect()
    const panelBox = panel.getBoundingClientRect()
    const ringCenter = ringBox.left + ringBox.width / 2
    const panelCenter = panelBox.left + panelBox.width / 2
    return { delta: Math.abs(ringCenter - panelCenter) }
  })
  expect(ring.delta).toBeLessThanOrEqual(4)

  const breakdownPopulated = await page.locator('foggle-highlights-card').evaluate((node) => node.getBoundingClientRect().height)
  await page.locator('foggle-highlights-card').evaluate(async (node) => {
    node.setAttribute('state', 'loading')
    await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
  })
  const breakdownLoading = await page.locator('foggle-highlights-card').evaluate((node) => node.getBoundingClientRect().height)
  expect(Math.abs(breakdownLoading - breakdownPopulated)).toBeLessThanOrEqual(4)
  await page.screenshot({ path: `${ARTIFACTS}/golf-breakdown-340.png`, fullPage: true })

  await page.setViewportSize({ width: 800, height: 1600 })
  await page.goto('/?view=approval-dark-520')
  const approvalPopulated = await page.locator('foggle-property-approval-card').evaluate((node) => node.getBoundingClientRect().height)
  await page.locator('foggle-property-approval-card').evaluate(async (node) => {
    node.setAttribute('state', 'loading')
    await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
  })
  const approvalLoading = await page.locator('foggle-property-approval-card').evaluate((node) => node.getBoundingClientRect().height)
  expect(Math.abs(approvalLoading - approvalPopulated)).toBeLessThanOrEqual(4)
  const skeletonCopy = await page.locator('foggle-property-approval-card').evaluate((node) => {
    const title = node.shadowRoot?.querySelector('.state-title.skel-copy')
    const copy = node.shadowRoot?.querySelector('.state-copy.skel-copy')
    return {
      title: title === null || title === undefined ? '' : getComputedStyle(title).color,
      copy: copy === null || copy === undefined ? '' : getComputedStyle(copy).color,
    }
  })
  expect(skeletonCopy.title).toBe('rgba(0, 0, 0, 0)')
  expect(skeletonCopy.copy).toBe('rgba(0, 0, 0, 0)')
  await page.goto('/?view=approval-dark-520')
  await page.screenshot({ path: `${ARTIFACTS}/approval-dark-520.png`, fullPage: true })

  await page.setViewportSize({ width: 420, height: 1600 })
  await page.goto('/?view=approval-dark-340')
  const approval340Populated = await page.locator('foggle-property-approval-card').evaluate((node) => node.getBoundingClientRect().height)
  await page.locator('foggle-property-approval-card').evaluate(async (node) => {
    node.setAttribute('state', 'loading')
    await (node as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
  })
  const approval340Loading = await page.locator('foggle-property-approval-card').evaluate((node) => {
    const title = node.shadowRoot?.querySelector('.state-title.skel-copy')
    return {
      height: node.getBoundingClientRect().height,
      title: title === null || title === undefined ? '' : getComputedStyle(title).color,
    }
  })
  expect(Math.abs(approval340Loading.height - approval340Populated)).toBeLessThanOrEqual(4)
  expect(approval340Loading.title).toBe('rgba(0, 0, 0, 0)')
  await page.goto('/?view=approval-dark-340')
  await page.screenshot({ path: `${ARTIFACTS}/approval-dark-340.png`, fullPage: true })
  await page.setViewportSize({ width: 800, height: 1600 })
  await page.goto('/?view=approval-dark-520')
  const rowButtons = await page.locator('foggle-property-approval-card').evaluate((node) => {
    const approve = node.shadowRoot?.querySelector('[aria-label="Approve Hcp band"]')
    const ignore = node.shadowRoot?.querySelector('[aria-label="Ignore Hcp band"]')
    if (!(approve instanceof HTMLElement) || !(ignore instanceof HTMLElement)) return 99
    return Math.abs(approve.getBoundingClientRect().top - ignore.getBoundingClientRect().top)
  })
  expect(rowButtons).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 1140, height: 1800 })
  await page.goto('/?view=states')
  await page.screenshot({ path: `${ARTIFACTS}/approval-states-sheet.png`, fullPage: true })
})

for (const view of STILLS) {
  test(`captures ${view.name}`, async ({ page }) => {
    await page.setViewportSize({ width: view.width, height: view.height })
    await page.goto(`/?view=${view.query}`)
    await expect(page.locator('foggle-conformance-card, foggle-entitlement-card, foggle-highlights-card, foggle-property-approval-card').first()).toBeVisible()
    await page.waitForTimeout(80)
    await page.screenshot({ path: `${ARTIFACTS}/${view.name}.png`, fullPage: true })
  })
}
