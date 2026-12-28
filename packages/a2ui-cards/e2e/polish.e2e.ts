import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const REQUIRED_WIDTHS = [480, 520, 560] as const
const EXTRA_WIDTHS = [300, 320, 375, 640] as const
const MINIMUM_DIVIDER_CLEARANCE = 8

interface DividerClearance {
  readonly cell: number
  readonly leftOfDivider: number | null
  readonly rightOfDivider: number | null
}

interface KpiGeometry {
  readonly cardWidth: number
  readonly rowHeight: number
  readonly clearances: readonly DividerClearance[]
  readonly splitWords: readonly string[]
  readonly valueLines: readonly (readonly string[])[]
}

async function mountConformance(
  page: import('@playwright/test').Page,
  width: number,
  state: 'populated' | 'loading',
): Promise<void> {
  await page.evaluate(
    async ({ width, state }) => {
      const stage = document.getElementById('stage') ?? document.body
      stage.replaceChildren()
      const host = document.createElement('div')
      host.id = 'polish-host'
      host.style.width = `${width}px`
      const card = document.createElement('foggle-conformance-card') as HTMLElement & {
        dataModel: Readonly<Record<string, unknown>>
        state: string
        updateComplete: Promise<boolean>
      }
      card.state = state
      card.dataModel = { preset: 'product-web', smoothVisits: 'Not measured yet', loadTime: 'Not measured yet' }
      host.append(card)
      stage.append(host)
      await card.updateComplete
      await document.fonts.ready
    },
    { width, state },
  )
}

async function measureKpiGeometry(page: import('@playwright/test').Page): Promise<KpiGeometry> {
  return page.locator('#polish-host foggle-conformance-card').evaluate((node) => {
    const root = node.shadowRoot
    const items = [...(root?.querySelectorAll('.kpi-item') ?? [])]
    const row = root?.querySelector('.kpi-row')
    const textRects = (element: Element | null): readonly DOMRect[] => {
      if (element === null) return []
      const range = document.createRange()
      range.selectNodeContents(element)
      return [...range.getClientRects()]
    }
    const lineTexts = (element: Element | null): readonly string[] => {
      const textNode = Array.from(element?.childNodes ?? []).find(
        (child): child is Text => child instanceof Text && child.data.trim().length > 0,
      )
      if (textNode === undefined) return []
      const tops = textRects(element).map((rect) => rect.top)
      const characters = [...textNode.data].map((character, index) => {
        const range = document.createRange()
        range.setStart(textNode, index)
        range.setEnd(textNode, index + 1)
        return { character, top: range.getBoundingClientRect().top }
      })
      return tops.map((top) =>
        characters
          .filter((entry) => Math.abs(entry.top - top) < 2)
          .map((entry) => entry.character)
          .join(''),
      )
    }
    const clearances = items.map((item, index) => {
      const rects = [...textRects(item.querySelector('.kpi-num')), ...textRects(item.querySelector('.kpi-lbl'))]
      const textLeft = Math.min(...rects.map((rect) => rect.left))
      const textRight = Math.max(...rects.map((rect) => rect.right))
      const cell = item.getBoundingClientRect()
      return {
        cell: index,
        leftOfDivider: index > 0 ? textLeft - cell.left : null,
        rightOfDivider: index < items.length - 1 ? cell.right - textRight : null,
      }
    })
    const valueLines = items.map((item) => lineTexts(item.querySelector('.kpi-num')))
    const splitWords = items.flatMap((item, index) => {
      const words = (item.querySelector('.kpi-num')?.textContent ?? '').split(/\s+/).filter((word) => word.length > 0)
      const lineWords = valueLines[index].flatMap((line) => line.split(/\s+/).filter((word) => word.length > 0))
      if (lineWords.join(' ') === words.join(' ')) return []
      return [lineWords.join('|')]
    })
    return {
      cardWidth: node.getBoundingClientRect().width,
      rowHeight: row?.getBoundingClientRect().height ?? 0,
      clearances,
      splitWords,
      valueLines,
    }
  })
}

function clearanceValues(geometry: KpiGeometry): readonly number[] {
  return geometry.clearances.flatMap((clearance) =>
    [clearance.leftOfDivider, clearance.rightOfDivider].filter((value): value is number => value !== null),
  )
}

for (const width of [...REQUIRED_WIDTHS, ...EXTRA_WIDTHS]) {
  test(`keeps KPI text at least 8px from dividers at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: Math.max(800, width + 80), height: 1400 })
    await page.goto('/?view=chat-light-520')
    await mountConformance(page, width, 'populated')
    const populated = await measureKpiGeometry(page)
    await page.locator('#polish-host').screenshot({ path: testInfo.outputPath(`a2ui-polish-conformance-${width}.png`) })
    expect(Math.round(populated.cardWidth)).toBe(width)
    const gaps = clearanceValues(populated)
    expect(gaps.length).toBe(4)
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(MINIMUM_DIVIDER_CLEARANCE)
    for (const lines of populated.valueLines) expect(lines.length).toBeGreaterThan(0)
    expect(populated.splitWords).toEqual([])

    await mountConformance(page, width, 'loading')
    const loading = await measureKpiGeometry(page)
    expect(loading.rowHeight - populated.rowHeight).toBe(0)
    for (const gap of clearanceValues(loading)) expect(gap).toBeGreaterThanOrEqual(MINIMUM_DIVIDER_CLEARANCE)

    writeFileSync(
      testInfo.outputPath(`kpi-measurements-${width}.json`),
      `${JSON.stringify({ width, populated, loading }, null, 2)}\n`,
    )

    await mountConformance(page, width, 'populated')
    const accessibility = await new AxeBuilder({ page }).include('#polish-host').analyze()
    expect(accessibility.violations).toEqual([])
  })
}

test('shows the privacy note and prompt pills in empty highlights and path cards', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 800, height: 1400 })
  await page.goto('/?view=chat-light-520')
  const rendered = await page.evaluate(async () => {
    const stage = document.getElementById('stage') ?? document.body
    stage.replaceChildren()
    const host = document.createElement('div')
    host.id = 'polish-host'
    host.style.width = '520px'
    host.style.display = 'flex'
    host.style.flexDirection = 'column'
    host.style.gap = '16px'
    const mount = async (tag: string, model: Readonly<Record<string, unknown>>) => {
      const card = document.createElement(tag) as HTMLElement & {
        dataModel: Readonly<Record<string, unknown>>
        state: string
        updateComplete: Promise<boolean>
      }
      card.state = 'empty'
      card.dataModel = model
      host.append(card)
      stage.append(host)
      await card.updateComplete
      return card
    }
    const highlights = await mount('foggle-highlights-card', {
      preset: 'neutral',
      items: [],
      suppressedGroups: 3,
      actorKind: 'person',
    })
    const path = await mount('foggle-path-card', {
      preset: 'neutral',
      steps: [],
      suppressedGroups: 2,
      actorKind: 'person',
      suggestedPrompts: ['Why is this empty?', 'Show all steps'],
    })
    const summary = (card: HTMLElement) => ({
      notes: [...(card.shadowRoot?.querySelectorAll('.path-note') ?? [])].map((note) => note.textContent?.trim()),
      pills: [...(card.shadowRoot?.querySelectorAll('.pills-grid .pill-btn') ?? [])].map((pill) => pill.textContent?.trim()),
      primary: [...(card.shadowRoot?.querySelectorAll('[data-primary-cta="true"]') ?? [])].map((cta) =>
        cta.textContent?.trim(),
      ),
      pillHeights: [...(card.shadowRoot?.querySelectorAll('.pills-grid .pill-btn') ?? [])].map(
        (pill) => pill.getBoundingClientRect().height,
      ),
    })
    return { highlights: summary(highlights), path: summary(path) }
  })
  expect(rendered.highlights.notes).toEqual(['Groups under 5 excluded for privacy'])
  expect(rendered.highlights.primary).toEqual(['Check again'])
  expect(rendered.path.notes).toEqual(['Groups under 5 excluded for privacy'])
  expect(rendered.path.pills).toEqual(['Why is this empty?', 'Show all steps'])
  expect(rendered.path.primary).toEqual(['Check local setup'])
  for (const height of rendered.path.pillHeights) expect(height).toBeGreaterThanOrEqual(44)
  await page.locator('foggle-highlights-card').screenshot({ path: testInfo.outputPath('a2ui-polish-highlights-empty-520.png') })
  await page.locator('foggle-path-card').screenshot({ path: testInfo.outputPath('a2ui-polish-path-empty-520.png') })
  const accessibility = await new AxeBuilder({ page }).include('#polish-host').analyze()
  expect(accessibility.violations).toEqual([])
})
