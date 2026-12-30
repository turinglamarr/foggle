import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Guards the marketing homepage copy and links from
// foggle-marketing-hero-mascot-spec.md plus June's locked picks:
// headline "Make it sticky. Keep it fast. Just ask.", primary CTA "Connect to your AI".

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishIndex = join(repoRoot, 'publish/index.html')
const pagePath = existsSync(publishIndex) ? publishIndex : join(repoRoot, 'site/index.html')
const html = readFileSync(pagePath, 'utf8')
const css = readFileSync(join(repoRoot, 'site/styles.css'), 'utf8')

const BANNED_JARGON = [
  'MCP', 'SDK', 'Firehose', 'Athena', 'rollups', 'k-anonymity', 'schema', 'JSON',
  'A2UI', 'telemetry', 'endpoint', 'API', 'SQL', 'pnpm', 'localhost', 'esbuild',
] as const

const decodeEntities = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')

const visibleText = (source: string): string =>
  decodeEntities(
    source
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ')

const readableAttributes = (source: string): readonly string[] =>
  [...source.matchAll(/\s(?:aria-label|title|alt|placeholder|content)=["']([^"']*)["']/gi)].map((match) =>
    decodeEntities(match[1] ?? ''),
  )

const hrefs = (source: string): readonly string[] =>
  [...source.matchAll(/\shref=["']([^"']*)["']/gi)].map((match) => match[1] ?? '')

const ids = (source: string): ReadonlySet<string> =>
  new Set([...source.matchAll(/\sid=["']([^"']+)["']/gi)].map((match) => match[1] ?? ''))

const anchorHrefs = (source: string): readonly string[] =>
  [...source.matchAll(/<a\b[^>]*\shref=["']([^"']*)["']/gi)].map((match) => match[1] ?? '')

const pageText = [visibleText(html), ...readableAttributes(html)].join('\n')

const connectPickerHtml = html.match(/<div class="connect-host-picker connect-workbench" id="connect-your-ai"[\s\S]*?id="connect-copy-status"[^>]*><\/p>\s*<\/div>/)?.[0] ?? ''
const htmlWithoutConnectPicker = html.replace(connectPickerHtml, ' ')

describe('marketing homepage copy', () => {
  it('uses the locked hero headline as the only h1', () => {
    const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => visibleText(match[1] ?? '').trim())
    expect(headings).toEqual(['Make it sticky. Keep it fast. Just ask.'])
    expect(html).toContain('Just <span class="gradient-accent">ask.</span>')
  })

  it('uses "Connect to your AI" for the hero and pricing buttons, pointing at the connect picker', () => {
    const connectButtons = [...html.matchAll(/<a\b[^>]*href="#connect-your-ai"[^>]*>([\s\S]*?)<\/a>/gi)].filter(
      (match) => visibleText(match[1] ?? '').trim() === 'Connect to your AI',
    )
    expect(connectButtons).toHaveLength(2)
    expect(html).not.toContain('class="primary-button"')
  })

  it('gives the hero and pricing buttons the white-on-obsidian enterprise primary treatment', () => {
    const enterpriseButtons = [...html.matchAll(/<a class="connect-enterprise-primary-button hero-enterprise-primary-button" href="#connect-your-ai">([\s\S]*?)<\/a>/g)]
    expect(enterpriseButtons).toHaveLength(2)
    enterpriseButtons.forEach((match) => {
      expect(visibleText(match[1] ?? '').trim()).toBe('Connect to your AI')
      expect(match[1]).toContain('connect-enterprise-primary-arrow')
    })
    expect(css).toContain('--connect-enterprise-primary-surface-top: #FFFFFF;')
    expect(css).toContain('--connect-enterprise-primary-ink: #0B0D12;')
    expect(css).toContain('.hero-enterprise-primary-button { min-height: 48px; height: 48px; padding: 0 22px; }')
  })

  it('uses the locked free-tier pricing copy', () => {
    expect(html).toContain('<p class="price-note">Free to start. No credit card required.</p>')
    expect(html).toContain('<h2 class="closing-title" id="pricing-title">Start free. Scale when you need.</h2>')
    expect(html).toContain('<p class="closing-subline">Free for small apps — not a trial. $10/mo when you grow.</p>')
    expect(visibleText(html)).not.toContain('7-day free trial')
  })

  it('offers "Try live Studio" as the quiet secondary link to /studio/', () => {
    expect(html).toMatch(/<a class="quiet-link" href="\.\/studio\/">Try live Studio<\/a>/)
  })

  it('leaves out the privacy line while privacy copy is on hold', () => {
    expect(visibleText(html)).not.toContain('No creepiness')
    expect(html).not.toContain('privacy-line')
  })

  it('shows the spec hero subhead and refreshed How it works steps', () => {
    const text = visibleText(html)
    expect(text).toContain('Shipping with AI is fast. Keeping people coming back is the hard part. Ask your AI what users love, what broke, and what to fix next.')
    expect(text).toContain('Choose your AI below and follow its steps. You sign in once. No API key to paste.')
    expect(text).not.toContain('Foggle shows up inside the AI chat you already use')
    expect(text).toContain('Every answer ends with a plain-English fix prompt for ChatGPT, Claude, Cursor, OpenCode, or Grok Bot. You approve every change.')
    expect(text).not.toContain('Sign in once')
    expect(text).toContain('What you can find out')
  })

  it('keeps visible copy, labels, and meta text free of pipeline jargon outside the connect picker', () => {
    const proseOutsidePicker = [visibleText(htmlWithoutConnectPicker), ...readableAttributes(htmlWithoutConnectPicker)]
      .join('\n')
      .replace(/API key/g, ' ')
      .replace(/Plaid Identity API/g, ' ')
    const hits = BANNED_JARGON.filter((term) => new RegExp(term, 'i').test(proseOutsidePicker))
    expect(hits).toEqual([])
  })

  it('allows only the approved setup words inside the connect picker', () => {
    const pickerText = visibleText(connectPickerHtml)
    const approvedInsidePicker = ['MCP', 'API', 'JSON', 'schema']
    const hits = BANNED_JARGON.filter((term) => !approvedInsidePicker.includes(term)).filter((term) =>
      new RegExp(term, 'i').test(pickerText),
    )
    expect(hits).toEqual([])
    const schemaWordsOutsideJsonKey = pickerText.replace(/"\$schema"/g, ' ')
    expect(schemaWordsOutsideJsonKey).not.toMatch(/schema/i)
  })
})

describe('marketing homepage links', () => {
  it('has no dead /signup/ or /pricing/ links', () => {
    const dead = hrefs(html).filter((href) => /\/(signup|pricing)\/?($|[?#])/i.test(href))
    expect(dead).toEqual([])
  })

  it('keeps Pricing as an in-page #pricing anchor that resolves', () => {
    expect(anchorHrefs(html)).toContain('#pricing')
    expect(ids(html).has('pricing')).toBe(true)
    expect(ids(html).has('how-it-works')).toBe(true)
  })

  it('resolves every in-page anchor to an element id', () => {
    const pageIds = ids(html)
    const missing = anchorHrefs(html)
      .filter((href) => href.startsWith('#'))
      .filter((href) => !pageIds.has(href.slice(1)))
    expect(missing).toEqual([])
  })

  it('points every relative link at a file that ships with the site', () => {
    const missing = hrefs(html)
      .filter((href) => href.startsWith('./'))
      .filter((href) => !href.startsWith('./studio/'))
      .filter((href) => !existsSync(join(repoRoot, 'site', (href.slice(2).split('?')[0] ?? href.slice(2)))))
    expect(missing).toEqual([])
  })

  it('keeps only the wordmark and "turing lamarr" in the footer', () => {
    const footer = html.slice(html.indexOf('<footer'))
    const footerLinks = anchorHrefs(footer).filter((href) => !href.startsWith('#'))
    expect(footerLinks).toEqual(['https://turinglamarr.xyz'])
    expect(footer).toContain('turing lamarr')
    expect(footer).not.toContain('MVP spec')
  })

  it('shows no "Sign in" header action and no "npm" or "GitHub" link text', () => {
    const linkTexts = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((match) => visibleText(match[1] ?? '').trim())
    expect(linkTexts).not.toContain('Sign in')
    expect(linkTexts).not.toContain('npm')
    expect(linkTexts).not.toContain('GitHub')
    expect(html).not.toContain('header-sign-in')
    expect(visibleText(html)).not.toMatch(/\bnpm\b/i)
  })
})

describe('marketing homepage look', () => {
  it('loads self-hosted Inter with font-display swap and a metric-matched fallback', () => {
    expect(css).toMatch(/@font-face\s*{[^}]*font-family:\s*"Inter";[^}]*font-display:\s*swap;[^}]*inter-latin\.woff2/)
    expect(css).toContain('size-adjust')
    expect(html).toContain('rel="preload" href="./fonts/inter-latin.woff2"')
    expect(existsSync(join(repoRoot, 'site/fonts/inter-latin.woff2'))).toBe(true)
  })

  it('uses the dark card tokens from flowTokens', () => {
    const tokens = readFileSync(join(repoRoot, 'packages/a2ui-cards/src/styles/flowTokens.ts'), 'utf8')
    const darkPairs = ['--foggle-canvas:#0A0B0E', '--foggle-surface:#111318', '--foggle-primary:#6F9BFF', '--foggle-on-surface:#F3F4F6']
    darkPairs.forEach((pair) => {
      expect(tokens).toContain(pair)
      const [name, value] = pair.split(':')
      expect(css).toContain(name + ': ' + value + ';')
    })
  })

  it('shows the real mascot above the chat frame with its intrinsic size', () => {
    const mascot = html.match(/<img class="hero-mascot"[^>]*>/)
    expect(mascot).not.toBeNull()
    expect(mascot?.[0]).toContain('src="./brand/foggle-mascot-v2-c.svg"')
    expect(mascot?.[0]).toContain('width="512"')
    expect(mascot?.[0]).toContain('height="512"')
    expect(mascot?.[0]).toMatch(/alt="[^"]+"/)
    expect(html.indexOf('hero-mascot')).toBeLessThan(html.indexOf('class="chat-frame"'))
    expect(existsSync(join(repoRoot, 'site/brand/foggle-mascot-v2-c.svg'))).toBe(true)
  })

  it('offers four "Try asking" pills with aria-pressed and a polite answer region', () => {
    const pills = [...html.matchAll(/<button class="prompt-pill"[^>]*>([\s\S]*?)<\/button>/g)]
    expect(pills.map((pill) => visibleText(pill[1] ?? '').trim())).toEqual([
      "Why did checkout drop after yesterday's deploy?",
      "What's slowest today?",
      'What are people actually using?',
      'Are any integrations failing?',
    ])
    expect(pills.map((pill) => /aria-pressed="(true|false)"/.exec(pill[0])?.[1])).toEqual(['true', 'false', 'false', 'false'])
    expect(html).toContain('role="group" aria-labelledby="try-asking-label"')
    expect(html).toContain('<div class="chat-answers" aria-live="polite">')
    expect(html).toMatch(/<script src="\.\/chat-showcase\.js(?:\?v=[0-9a-f]+)?"><\/script>/)
    expect(existsSync(join(repoRoot, 'site/chat-showcase.js'))).toBe(true)
  })

  it('includes the four sample answers and the sample label', () => {
    const text = visibleText(html)
    expect(text).toContain("Checkout dropped after yesterday's deploy, mostly at the payment step.")
    expect(text).toContain('Search results slowed to 4 seconds today while other pages stayed near 1 second.')
    expect(text).toContain('Search and saved items drive weekly return visits, while the tips panel is rarely opened.')
    expect(text).toContain('Plaid Identity API started returning 503 errors 14 minutes ago, blocking 186 users in onboarding.')
    expect(text).toContain('Sample question and answer.')
  })

  it('puts one live card inside each hero reply and no standalone cards section', () => {
    const exchanges = [...html.matchAll(/<div class="chat-exchange" id="sample-([a-z]+)"[\s\S]*?<\/foggle-[a-z-]+>/g)]
    expect(exchanges.map((exchange) => exchange[1])).toEqual(['checkout', 'slowest', 'usage', 'integrations'])
    expect(exchanges.map((exchange) => /<(foggle-[a-z-]+)/.exec(exchange[0])?.[1])).toEqual([
      'foggle-path-card',
      'foggle-highlights-card',
      'foggle-conformance-card',
      'foggle-dependency-impact-card',
    ])
    expect(html).toContain(`ai-prompt="Find what changed in the payment step in yesterday's deploy and fix it."`)
    expect(html).toMatch(/<script src="\.\/cards\.js(?:\?v=[0-9a-f]+)?" defer><\/script>/)
    expect(html).not.toContain('id="cards"')
    expect(html).not.toContain('simple cards')
    expect(html).not.toContain('privacy-line')
    expect(existsSync(join(repoRoot, 'site/cards.js'))).toBe(true)
    expect(existsSync(join(repoRoot, 'scripts/build-marketing-cards.mjs'))).toBe(true)
    expect(existsSync(join(repoRoot, 'scripts/marketing-cards-entry.ts'))).toBe(true)
  })

  it('loads the Plaid 503 sample through the dependency-impact entry and embeds it borderless', () => {
    const cardsEntry = readFileSync(join(repoRoot, 'scripts/marketing-cards-entry.ts'), 'utf8')
    expect(cardsEntry).toContain("from '../packages/a2ui-cards/src/entries/dependencyImpact.js'")
    expect(cardsEntry).toContain("dependencyServiceName: 'Plaid Identity API'")
    expect(cardsEntry).toContain('httpStatusCodes: [503]')
    expect(css).toContain('--dependency-impact-card-specular-highlight: transparent;')
  })

  it('marks the default sample so the other replies stay hidden before first paint', () => {
    expect(html).toContain('id="sample-checkout" data-sample="checkout" data-selected="true"')
    expect(css).toMatch(/\.chat-exchange:not\(\[data-selected="true"\]\)\s*{\s*display:\s*none;/)
    expect(css).toMatch(/\.chat-showcase-ready \.chat-exchange:not\(\[data-selected="true"\]\)\s*{\s*display:\s*flex;\s*visibility:\s*hidden;/)
  })

  it('keeps the pill font inherited and the same weight when selected', () => {
    const pill = /\.prompt-pill\s*{([^}]*)}/.exec(css)?.[1] ?? ''
    const selected = /\.prompt-pill\[aria-pressed="true"\]\s*{([^}]*)}/.exec(css)?.[1] ?? ''
    expect(pill).toContain('font-family: inherit;')
    expect(selected).not.toContain('font-weight')
  })

  it('follows the uniformity spec for hero alignment, pill stack, and card hooks', () => {
    const tokens = readFileSync(join(repoRoot, 'packages/a2ui-cards/src/styles/flowTokens.ts'), 'utf8')
    expect(css).toContain('--mascot-overhang-desktop: calc(var(--mascot-desktop-size) - var(--mascot-overlap-desktop));')
    expect(css).toContain('padding-top: var(--mascot-overhang-desktop);')
    expect(css).not.toContain('padding-top: 144px;')
    expect(css).toMatch(/\.prompt-pills\s*{[^}]*flex-direction:\s*column;/)
    expect(css).toMatch(/\.prompt-pill\s*{[^}]*width:\s*100%;/)
    expect(css).toMatch(/@media \(max-width: 839px\)\s*{\s*\.steps\s*{\s*margin-top:\s*var\(--space-24\);/)
    expect(css).toContain('--foggle-card-border-color: transparent;')
    expect(css).toContain('--foggle-card-primary-action-border: var(--foggle-outline);')
    expect(css).toMatch(/\.chat-showcase-ready \.chat-card-slot\s*{[^}]*min-height:/)
    expect(tokens).toContain('border-color:var(--foggle-card-border-color,var(--foggle-outline-variant))')
    expect(tokens).toContain('background:var(--foggle-card-primary-action-background,var(--foggle-primary))')
  })

  it('centers the sticky hero copy only on viewports at least 840px wide and 500px tall', () => {
    const stickyRule = /@media \(min-width: 840px\) and \(min-height: 500px\)\s*{\s*\.hero-copy\s*{([^}]*)}/.exec(css)?.[1] ?? ''
    expect(stickyRule).toContain('position: sticky;')
    expect(stickyRule).toContain('calc(var(--header-height) + 32px)')
    expect(stickyRule).toContain('calc(var(--header-height) / 2 + 50vh - var(--hero-copy-half-height))')
    expect(css).toContain('--hero-copy-half-height: 164px;')
    expect(css).toMatch(/@media \(min-width: 840px\) and \(max-width: 1130px\) and \(min-height: 500px\)\s*{\s*\.hero-copy\s*{\s*--hero-copy-half-height: 176px;/)
    expect(css.match(/\.hero-copy\s*{[^}]*position:\s*sticky/g)).toHaveLength(1)
  })

  it('publishes absolute Open Graph and Twitter thumbnail tags for link previews', () => {
    const metaContent = (attribute: string, name: string): string | undefined =>
      new RegExp('<meta ' + attribute + '="' + name + '" content="([^"]*)">').exec(html)?.[1]
    const thumbnail = 'https://foggle.turinglamarr.xyz/brand/foggle-og-proposal-1200x630.png?v=2'
    expect({
      url: metaContent('property', 'og:url'),
      type: metaContent('property', 'og:type'),
      image: metaContent('property', 'og:image'),
      imageWidth: metaContent('property', 'og:image:width'),
      imageHeight: metaContent('property', 'og:image:height'),
      twitterImage: metaContent('name', 'twitter:image'),
    }).toEqual({
      url: 'https://foggle.turinglamarr.xyz/',
      type: 'website',
      image: thumbnail,
      imageWidth: '1200',
      imageHeight: '630',
      twitterImage: thumbnail,
    })
    const png = readFileSync(join(repoRoot, 'site/brand/foggle-og-proposal-1200x630.png'))
    expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({ width: 1200, height: 630 })
  })

  it('keeps every share image in the published site on an absolute https URL', () => {
    const pages = ['site', 'publish']
      .map((directory) => join(repoRoot, directory))
      .filter((directory) => existsSync(directory))
      .flatMap((directory) =>
        readdirSync(directory, { recursive: true })
          .map(String)
          .filter((file) => file.endsWith('.html'))
          .map((file) => join(directory, file)),
      )
    const shareImages = pages.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/<meta (?:property|name)="(?:og:image|twitter:image)" content="([^"]*)">/g)]
        .map((match) => ({ file, image: match[1] })),
    )
    expect(pages.length).toBeGreaterThan(0)
    expect(shareImages.length).toBeGreaterThan(0)
    expect(shareImages.filter(({ image }) => !image.startsWith('https://'))).toEqual([])
  })

  it('keeps scripts and styles external for the strict content policy', () => {
    expect(html).not.toMatch(/<script\b(?![^>]*\ssrc=)(?![^>]*\stype=["']application\/ld\+json["'])[^>]*>/i)
    expect(html).not.toMatch(/\sstyle\s*=/i)
    expect(html).not.toMatch(/<style\b/i)
  })

  it('detects inline scripts and styles, and allows external scripts', () => {
    const inlineScript = /<script\b(?![^>]*\ssrc=)(?![^>]*\stype=["']application\/ld\+json["'])[^>]*>/i
    const inlineStyle = /<style\b/i
    expect('<script>alert(1)</script>').toMatch(inlineScript)
    expect('<style>body{}</style>').toMatch(inlineStyle)
    expect('<script src="chat-showcase.js"></script>').not.toMatch(inlineScript)
    expect('<script type="application/ld+json">{"@type":"FAQPage"}</script>').not.toMatch(inlineScript)
  })
})
