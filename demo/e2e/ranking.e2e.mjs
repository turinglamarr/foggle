// Playwright check of ranking on the built demo (demo/dist).
// Run: pnpm demo:build && pnpm test:e2e
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const demoDir = resolve(import.meta.dirname, '..')
const port = Number(process.env.E2E_PORT ?? 5193)
const base = `http://localhost:${port}/`
const declaredOrder =
  'wallet.balance insights.chart rewards.banner promo.carousel tip.survey quick.tip help.link'

if (!existsSync(resolve(demoDir, 'dist/index.html'))) {
  console.error('demo/dist is missing. Run pnpm demo:build first.')
  process.exit(1)
}

const server = spawn(process.execPath, [resolve(demoDir, 'serve.mjs')], {
  env: { ...process.env, PORT: String(port) },
  stdio: 'ignore',
})

const serverResponds = () => fetch(base).then((response) => response.ok, () => false)

const waitForServer = async (attemptsLeft = 50) => {
  if (await serverResponds()) return
  if (attemptsLeft === 0) throw new Error(`demo server did not start on ${base}`)
  await new Promise((done) => setTimeout(done, 100))
  return waitForServer(attemptsLeft - 1)
}

const runCheck = async ([name, run]) => {
  try {
    await run()
    console.log(`ok   ${name}`)
    return true
  } catch (error) {
    console.log(`FAIL ${name}\n     ${error.message}`)
    return false
  }
}

const browser = await chromium.launch()

// Records console.error calls and uncaught errors on window, so the test can
// read them back without keeping a mutable list in the test.
const captureErrors = () => {
  window.__e2eErrors = []
  const originalError = console.error.bind(console)
  console.error = (...args) => {
    window.__e2eErrors = [...window.__e2eErrors, args.map(String).join(' ')]
    originalError(...args)
  }
  window.addEventListener('error', (event) => {
    window.__e2eErrors = [...window.__e2eErrors, String(event.message)]
  })
  window.addEventListener('unhandledrejection', (event) => {
    window.__e2eErrors = [...window.__e2eErrors, String(event.reason)]
  })
}

const openFreshDemo = async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.addInitScript(captureErrors)
  await page.goto(base)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.waitForSelector('.demo-feed [data-foggle-widget]')
  await page.waitForTimeout(1500)
  return page
}

const pageErrors = (page) => page.evaluate(() => window.__e2eErrors ?? [])

const feedOrder = (page) =>
  page.$$eval('.demo-feed [data-foggle-widget]', (els) =>
    els.map((e) => e.getAttribute('data-foggle-widget')).join(' '),
  )

const storedEvents = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('foggle:events:v1') ?? '[]'))

const storedStats = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('foggle:stats:v1') ?? '{}'))

const rankingCount = (stats, id) =>
  (stats[id]?.signals?.click?.count ?? 0) + (stats[id]?.signals?.enter?.count ?? 0)

const eventKind = (event) => {
  if (event.event === '$impression') return 'impression'
  if (event.event === '$interaction') return 'interaction'
  return event.kind
}

const eventWidget = (event) => event.properties?.widget ?? event.widget

const eventInteraction = (event) => event.properties?.interaction_type ?? event.interactionType

const recorded = async (page, widget, type) =>
  (await storedEvents(page)).some(
    (event) =>
      eventKind(event) === 'interaction' &&
      eventWidget(event) === widget &&
      eventInteraction(event) === type,
  )

const widgetIn = (page, id) => page.locator(`.demo-feed [data-foggle-widget="${id}"]`)

const scrollWholeFeed = async (page) => {
  for (const card of await page.$$('.demo-feed [data-foggle-widget]')) {
    await card.scrollIntoViewIfNeeded()
    await page.waitForTimeout(1200)
  }
  await page.evaluate(() => window.scrollTo(0, 0))
}

const reloadDemo = async (page) => {
  await page.reload()
  await page.waitForSelector('.demo-feed [data-foggle-widget]')
  await page.waitForTimeout(1500)
}

const clickCardPadding = async (page, id) => {
  const card = widgetIn(page, id)
  await card.scrollIntoViewIfNeeded()
  await card.click({ position: { x: 8, y: 8 } })
  await page.waitForTimeout(1000)
}

const checks = [
  [
    'view impressions do not change the order, across scrolling and reload',
    async () => {
      const page = await openFreshDemo()
      assert.equal(await feedOrder(page), declaredOrder)
      await scrollWholeFeed(page)
      assert.equal(await feedOrder(page), declaredOrder)
      await reloadDemo(page)
      await scrollWholeFeed(page)
      assert.equal(await feedOrder(page), declaredOrder)
      const impressions = (await storedEvents(page)).filter((event) => eventKind(event) === 'impression')
      assert.ok(impressions.length > 0, 'impressions were recorded')
      const afterViews = await storedStats(page)
      assert.equal(rankingCount(afterViews, 'help.link'), 0)
      assert.equal(rankingCount(afterViews, 'quick.tip'), 0)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
  [
    'a click moves the clicked widget up',
    async () => {
      const page = await openFreshDemo()
      await clickCardPadding(page, 'help.link')
      const order = (await feedOrder(page)).split(' ')
      assert.ok(await recorded(page, 'help.link', 'click'))
      assert.ok(order.indexOf('help.link') < 6, `help.link moved up: ${order.join(' ')}`)
      assert.equal((await storedStats(page))['help.link']?.signals?.click?.count, 1)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
  [
    'Enter on a non-native element moves the widget up',
    async () => {
      const page = await openFreshDemo()
      const heading = widgetIn(page, 'quick.tip').locator('h3')
      await heading.scrollIntoViewIfNeeded()
      await heading.dispatchEvent('keydown', { key: 'Enter', code: 'Enter' })
      await page.waitForTimeout(1000)
      const order = (await feedOrder(page)).split(' ')
      assert.ok(await recorded(page, 'quick.tip', 'keydown'))
      assert.ok(order.indexOf('quick.tip') < 5, `quick.tip moved up: ${order.join(' ')}`)
      assert.equal((await storedStats(page))['quick.tip']?.signals?.enter?.count, 1)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
  [
    'Space on a non-native element is recorded and does not change the order',
    async () => {
      const page = await openFreshDemo()
      const heading = widgetIn(page, 'help.link').locator('h3')
      await heading.scrollIntoViewIfNeeded()
      await heading.dispatchEvent('keydown', { key: ' ', code: 'Space' })
      await page.waitForTimeout(1000)
      assert.ok(await recorded(page, 'help.link', 'keydown'))
      assert.equal(await feedOrder(page), declaredOrder)
      assert.equal(rankingCount(await storedStats(page), 'help.link'), 0)
      await reloadDemo(page)
      assert.equal(await feedOrder(page), declaredOrder)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
  [
    'submit is recorded and change does not change the order',
    async () => {
      const page = await openFreshDemo()
      const help = widgetIn(page, 'help.link')
      await help.scrollIntoViewIfNeeded()
      // Opening the chat is a click, so it ranks. Compare against the order after it.
      await help.getByRole('button', { name: 'Start a chat' }).click()
      await page.waitForTimeout(1000)
      const afterOpen = await feedOrder(page)
      const rankingAfterOpen = rankingCount(await storedStats(page), 'help.link')
      const input = help.locator('#help-chat-input')
      await input.fill('hello')
      await input.press('Tab')
      await page.waitForTimeout(800)
      // Choice B rich defaults capture click, keydown, and submit. Change stays
      // activity that must not move rank, and it is not in the default event list.
      assert.equal(await recorded(page, 'help.link', 'change'), false)
      assert.equal(await feedOrder(page), afterOpen)
      await input.fill('again')
      await help.locator('form.help-compose').evaluate((form) => form.requestSubmit())
      await page.waitForTimeout(800)
      assert.ok(await recorded(page, 'help.link', 'submit'))
      assert.equal(await feedOrder(page), afterOpen)
      assert.equal(rankingCount(await storedStats(page), 'help.link'), rankingAfterOpen)
      await reloadDemo(page)
      assert.equal(await feedOrder(page), afterOpen)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
  [
    'the order after a click persists across reloads and impressions',
    async () => {
      const page = await openFreshDemo()
      await clickCardPadding(page, 'help.link')
      await reloadDemo(page)
      const settled = await feedOrder(page)
      assert.notEqual(settled, declaredOrder)
      await reloadDemo(page)
      assert.equal(await feedOrder(page), settled)
      await scrollWholeFeed(page)
      await reloadDemo(page)
      assert.equal(await feedOrder(page), settled)
      assert.deepEqual(await pageErrors(page), [])
      await page.close()
    },
  ],
]

const outcomes = await waitForServer()
  .then(() =>
    checks.reduce(
      async (pending, check) => [...(await pending), await runCheck(check)],
      Promise.resolve([]),
    ),
  )
  .finally(async () => {
    await browser.close()
    server.kill()
  })

const passed = outcomes.filter(Boolean).length
console.log(`${passed}/${outcomes.length} passed`)
process.exitCode = passed === outcomes.length ? 0 : 1
