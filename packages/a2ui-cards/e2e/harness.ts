import { registerFoggleA2uiElements } from '../src/elements/register.js'
import type { FoggleCardBase } from '../src/elements/cardBase.js'
import {
  AGRI_BREAKDOWN_MODEL,
  AGRI_FUNNEL_MODEL,
  AGRI_METRIC_MODEL,
  FACTORY_BREAKDOWN_MODEL,
  FACTORY_FUNNEL_MODEL,
  FACTORY_METRIC_MODEL,
  GOLF_APPROVAL_MODEL,
  GOLF_BREAKDOWN_MODEL,
  GOLF_FUNNEL_MODEL,
  GOLF_METRIC_MODEL,
} from '../src/cards/domainModels.js'
import golfPayload from '../fixtures/golf-putting-greens.json'
import factoryPayload from '../fixtures/factory-shift2-stalls.json'
import agriPayload from '../fixtures/agri-missed-irrigation.json'

registerFoggleA2uiElements()

const PATH_CTA_PROMPT =
  'Here is my product overview from Foggle. Suggest the single most useful fix and explain why.'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'chat-dark-520'
const theme = view.includes('light') ? 'light' : 'dark'

document.documentElement.setAttribute('data-theme', theme)
document.documentElement.setAttribute('data-chat-width', view.includes('340') ? '340' : view.includes('1280') ? '1280' : '520')
document.body.classList.add('is-still')

const stage = document.getElementById('stage')
if (stage !== null) renderView(stage, view)

function renderView(stage: HTMLElement, currentView: string): void {
  if (currentView === 'desktop-healthy') {
    renderDesktopSplit(stage, 'healthy')
    return
  }
  if (currentView === 'desktop-degraded') {
    renderDesktopSplit(stage, 'degraded')
    return
  }
  if (currentView === 'mobile-healthy') {
    renderMobileHealthy(stage)
    return
  }
  if (currentView === 'states' || currentView === 'states-dark') {
    renderStatesSheet(stage)
    return
  }
  if (currentView === 'security') {
    renderSecuritySheet(stage)
    return
  }
  if (currentView === 'openurl') {
    renderOpenUrlSheet(stage)
    return
  }
  if (currentView === 'path-cta-520' || currentView === 'path-cta-340' || currentView === 'path-cta-empty') {
    renderPathCta(stage, currentView)
    return
  }
  if (currentView === 'golf' || currentView === 'golf-340') {
    renderDomain(stage, 'Golf · putting greens drop-off', GOLF_METRIC_MODEL, GOLF_BREAKDOWN_MODEL, GOLF_FUNNEL_MODEL, golfPayload)
    return
  }
  if (currentView.startsWith('approval')) {
    renderApproval(stage, currentView)
    return
  }
  if (currentView === 'factory') {
    renderDomain(stage, 'Factory · shift 2 stall breakdown', FACTORY_METRIC_MODEL, FACTORY_BREAKDOWN_MODEL, FACTORY_FUNNEL_MODEL, factoryPayload)
    return
  }
  if (currentView === 'agri') {
    renderDomain(stage, 'Agriculture · missed irrigation summary', AGRI_METRIC_MODEL, AGRI_BREAKDOWN_MODEL, AGRI_FUNNEL_MODEL, agriPayload)
    return
  }
  renderChatThread(stage, currentView)
}

function renderDesktopSplit(stage: HTMLElement, health: 'healthy' | 'degraded'): void {
  const heading = takeHeading(stage)
  const split = document.createElement('div')
  split.className = 'desktop-split'
  const main = document.createElement('div')
  main.className = 'desktop-main'
  const rail = document.createElement('aside')
  rail.className = 'desktop-rail'
  rail.setAttribute('aria-label', 'Most common path rail')
  main.append(
    card('foggle-conformance-card', 'foggle_conformance_acme', 'populated', { health }),
    card('foggle-highlights-card', 'foggle_highlights_acme', 'populated'),
  )
  rail.append(card('foggle-path-card', 'foggle_path_acme', 'populated'))
  split.append(main, rail)
  stage.append(heading, split)
}

function renderMobileHealthy(stage: HTMLElement): void {
  const heading = takeHeading(stage)
  const frame = document.createElement('div')
  frame.className = 'mobile-frame'
  const divider = document.createElement('div')
  divider.className = 'mobile-divider'
  frame.append(
    card('foggle-conformance-card', 'foggle_conformance_mobile', 'populated', { health: 'healthy' }),
    divider,
    card('foggle-path-card', 'foggle_path_mobile', 'populated'),
  )
  stage.append(heading, frame)
}

function renderChatThread(stage: HTMLElement, currentView: string): void {
  const heading = takeHeading(stage)
  const chatStage = document.createElement('div')
  chatStage.className = 'chat-stage'
  const column = document.createElement('div')
  column.className = 'chat-column'
  const header = document.createElement('div')
  header.className = 'host-header'
  const badge = document.createElement('span')
  badge.className = 'host-badge'
  const dot = document.createElement('span')
  dot.className = 'host-dot'
  badge.append(dot, document.createTextNode(chatLabel(currentView)))
  const widthLabel = document.createElement('span')
  widthLabel.textContent = currentView.includes('340') ? '340px column' : '520px column'
  header.append(badge, widthLabel)
  const user = document.createElement('div')
  user.className = 'msg-user'
  user.textContent = 'How is my product doing today, and where are visitors dropping off?'
  const assistant = document.createElement('div')
  assistant.className = 'msg-assistant'
  const prose = document.createElement('p')
  prose.className = 'msg-prose'
  prose.textContent = 'Your product is fast and healthy at 88% Golden Path Conformance, with one Safari checkout snag to fix.'
  assistant.append(
    prose,
    card('foggle-conformance-card', 'chat_conformance', 'populated', { health: 'healthy' }),
    card('foggle-highlights-card', 'chat_highlights', 'populated'),
    card('foggle-path-card', 'chat_path', 'populated'),
    card('foggle-entitlement-card', 'chat_entitlement', 'entitlement-limited'),
  )
  column.append(header, user, assistant)
  chatStage.append(column)
  stage.append(heading, chatStage)
}

function chatLabel(currentView: string): string {
  if (currentView.includes('340')) return 'Mobile Chat · A2UI v1.0'
  if (currentView.includes('light')) return 'Chat Host (Light) · A2UI v1.0'
  return 'Chat Host (Dark) · A2UI v1.0'
}

function renderStatesSheet(stage: HTMLElement): void {
  const heading = takeHeading(stage)
  const sheet = document.createElement('div')
  sheet.className = 'states-sheet'
  const header = document.createElement('div')
  header.className = 'states-header'
  const title = document.createElement('h1')
  title.textContent = 'Foggle A2UI Cards — Required States Matrix (Dark Host)'
  const note = document.createElement('span')
  note.textContent = '0px skeleton CLS · plain-English empty/error · informational entitlement'
  header.append(title, note)
  const grid = document.createElement('div')
  grid.className = 'states-grid'
  grid.append(
    labeled('01 · Loading (0px height shift skeleton)', card('foggle-conformance-card', 'sheet_loading', 'loading')),
    labeled('02 · Empty (onboarding next step)', card('foggle-conformance-card', 'sheet_empty', 'empty')),
    labeled('03 · Error (plain-English recovery)', card('foggle-highlights-card', 'sheet_error', 'error')),
    labeled('04 · Entitlement-Limited (informational only)', card('foggle-entitlement-card', 'sheet_entitlement', 'entitlement-limited')),
    labeled('05 · Approval loading', card('foggle-property-approval-card', 'sheet_approval_loading', 'loading', { model: GOLF_APPROVAL_MODEL })),
    labeled('06 · Approval populated', card('foggle-property-approval-card', 'sheet_approval_populated', 'populated', { model: GOLF_APPROVAL_MODEL })),
    labeled('07 · Approval empty', card('foggle-property-approval-card', 'sheet_approval_empty', 'empty')),
    labeled('08 · Approval error', card('foggle-property-approval-card', 'sheet_approval_error', 'error')),
  )
  sheet.append(header, grid)
  stage.append(heading, sheet)
}

function labeled(label: string, element: HTMLElement): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'state-cell'
  const caption = document.createElement('span')
  caption.className = 'state-label'
  caption.textContent = label
  wrap.append(caption, element)
  return wrap
}

function renderSecuritySheet(stage: HTMLElement): void {
  const heading = takeHeading(stage)
  stage.append(heading)
  const fits = ['contain', 'cover', 'fill', 'none', 'scaleDown'] as const
  fits.forEach((fit) => {
    const surface = document.createElement('foggle-a2ui-surface') as HTMLElement & { messages: readonly unknown[] }
    surface.messages = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: `image_${fit}`,
          catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
          components: [
            {
              id: 'root',
              component: 'Image',
              url: 'https://foggle.turinglamarr.xyz/favicon.ico',
              description: `Fit ${fit}`,
              fit,
            },
          ],
        },
      },
    ]
    stage.append(surface)
  })
  stage.append(
    card('foggle-conformance-card', 'sec_conformance', 'populated', { health: 'healthy' }),
    card('foggle-highlights-card', 'sec_highlights', 'populated'),
    card('foggle-path-card', 'sec_path', 'populated'),
    card('foggle-entitlement-card', 'sec_entitlement', 'entitlement-limited'),
  )
}

function renderOpenUrlSheet(stage: HTMLElement): void {
  const heading = takeHeading(stage)
  const surface = document.createElement('foggle-a2ui-surface') as HTMLElement & { messages: readonly unknown[] }
  surface.messages = [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'openurl_surface',
        catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
        components: [
          { id: 'root', component: 'Button', child: 'label', action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com/docs' } } } },
          { id: 'label', component: 'Text', text: 'Open docs' },
        ],
      },
    },
  ]
  stage.append(heading, surface)
}

function takeHeading(stage: HTMLElement): HTMLElement {
  const heading = stage.querySelector('h1')
  stage.replaceChildren()
  if (heading instanceof HTMLElement) return heading
  const fallback = document.createElement('h1')
  fallback.className = 'sr-only'
  fallback.textContent = 'Foggle cards'
  return fallback
}

function renderApproval(stage: HTMLElement, currentView: string): void {
  const heading = takeHeading(stage)
  const chatStage = document.createElement('div')
  chatStage.className = 'chat-stage'
  const column = document.createElement('div')
  column.className = 'chat-column'
  const header = document.createElement('div')
  header.className = 'host-header'
  const badge = document.createElement('span')
  badge.className = 'host-badge'
  const dot = document.createElement('span')
  dot.className = 'host-dot'
  badge.append(dot, document.createTextNode(approvalLabel(currentView)))
  header.append(badge)
  const assistant = document.createElement('div')
  assistant.className = 'msg-assistant'
  assistant.append(card('foggle-property-approval-card', 'foggle_property_approval_proj_golf', 'populated', { model: GOLF_APPROVAL_MODEL }))
  column.append(header, assistant)
  chatStage.append(column)
  stage.append(heading, chatStage)
}

function approvalLabel(currentView: string): string {
  if (currentView.includes('340')) return 'Pending fields · 340px'
  if (currentView.includes('light')) return 'Pending fields · Light'
  if (currentView.includes('1280')) return 'Pending fields · 1280px'
  return 'Pending fields · Dark'
}

function renderDomain(
  stage: HTMLElement,
  label: string,
  metric: Readonly<Record<string, unknown>>,
  breakdown: Readonly<Record<string, unknown>>,
  funnel: Readonly<Record<string, unknown>>,
  payload: unknown,
): void {
  const heading = takeHeading(stage)
  const chatStage = document.createElement('div')
  chatStage.className = 'chat-stage'
  const column = document.createElement('div')
  column.className = 'chat-column'
  const header = document.createElement('div')
  header.className = 'host-header'
  const badge = document.createElement('span')
  badge.className = 'host-badge'
  const dot = document.createElement('span')
  dot.className = 'host-dot'
  badge.append(dot, document.createTextNode(label))
  header.append(badge)
  const assistant = document.createElement('div')
  assistant.className = 'msg-assistant'
  const surface = document.createElement('foggle-a2ui-surface') as HTMLElement & { messages: readonly unknown[] }
  surface.messages = Array.isArray(payload) ? payload : [payload]
  assistant.append(
    card('foggle-conformance-card', 'domain_metric', 'populated', { model: metric }),
    card('foggle-highlights-card', 'domain_breakdown', 'populated', { model: breakdown }),
    card('foggle-path-card', 'domain_funnel', 'populated', { model: funnel }),
    surface,
  )
  column.append(header, assistant)
  chatStage.append(column)
  stage.append(heading, chatStage)
}

function renderPathCta(stage: HTMLElement, currentView: string): void {
  const heading = takeHeading(stage)
  const chatStage = document.createElement('div')
  chatStage.className = 'chat-stage'
  const column = document.createElement('div')
  column.className = 'chat-column'
  const assistant = document.createElement('div')
  assistant.className = 'msg-assistant'
  const state = currentView === 'path-cta-empty' ? 'empty' : 'populated'
  assistant.append(
    card('foggle-path-card', 'foggle_path_cta', state, { aiPrompt: PATH_CTA_PROMPT }),
  )
  column.append(assistant)
  chatStage.append(column)
  stage.append(heading, chatStage)
}

function card(
  tag: string,
  surfaceId: string,
  state: string,
  options: {
    readonly health?: string
    readonly mobileCtaFirst?: boolean
    readonly model?: Readonly<Record<string, unknown>>
    readonly aiPrompt?: string
  } = {},
): HTMLElement {
  const element = document.createElement(tag) as FoggleCardBase & { aiPrompt?: string }
  element.setAttribute('surface-id', surfaceId)
  element.setAttribute('state', state)
  element.setAttribute('upgrade-url', 'https://foggle.turinglamarr.xyz/pricing')
  element.setAttribute('data-theme', theme)
  if (options.health !== undefined) element.setAttribute('health', options.health)
  if (options.mobileCtaFirst === true) element.setAttribute('mobile-cta-first', '')
  if (options.model !== undefined) element.dataModel = options.model
  if (options.aiPrompt !== undefined) {
    const pathCard = element as FoggleCardBase & { aiPrompt?: string }
    pathCard.aiPrompt = options.aiPrompt
  }
  return element
}
