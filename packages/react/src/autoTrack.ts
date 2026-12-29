/**
 * Opt-in automatic interaction tracking for slot content.
 *
 * `autoTrack` on the provider controls which native events inside a widget are
 * recorded as `interaction` events, and what context those events carry. It
 * captures structure only: element, role, action, widget metadata and coarse
 * environment data. It never captures text content, input values or URLs with
 * their query strings.
 */

import { attemptSafely } from '@foggle/core'
import { clearNetworkInteraction, installNetworkAutoTrack } from '@foggle/web'
import type { LocationSource, NetworkAutoTrackOptions, NetworkAutoTrackRuntime } from '@foggle/web'

export interface AutoTrackOptions {
  /** Record clicks. Defaults to true. */
  clicks?: boolean
  /**
   * Record Enter/Space activation for elements that are not natively
   * activatable. Native controls already emit a click. Defaults to false.
   */
  keyboard?: boolean
  /**
   * Additional native event types recorded from inside widget content, for
   * example ['dblclick', 'submit', 'change', 'focusin']. Defaults to none.
   * Continuous types such as scroll or pointermove are allowed but generate a
   * lot of events, so they are never enabled implicitly.
   */
  events?: string[]
  /**
   * Attach the widget descriptor (name, component, description) and the
   * element/role/action descriptor under `meta`. Defaults to false.
   */
  detail?: boolean
  /**
   * Attach coarse environment data (user agent, platform, language, viewport,
   * page URL without query or hash) under `meta`. Defaults to false.
   */
  env?: boolean
  /**
   * Selector to action-name map. The first entry whose selector matches an
   * ancestor of the event target wins, unless the matched element carries
   * `data-action`, which always takes precedence.
   */
  actions?: Record<string, string>
  /**
   * Record continuous visible dwell as a `dwell` signal, in milliseconds.
   * Defaults to false. When false, no dwell listeners or timers are attached.
   */
  dwell?: boolean
  /** Record fetch and XMLHttpRequest dependency calls. Defaults to false. */
  readonly network?: boolean | NetworkAutoTrackOptions
}

export interface ResolvedAutoTrack {
  /** Final ordered set of native event types to capture. */
  events: string[]
  detail: boolean
  env: boolean
  actions: Record<string, string>
  dwell: boolean
  /** Present only when network tracking is enabled. */
  readonly network?: NetworkAutoTrackOptions
}

/** The small slice of Element the descriptors need, so they stay pure and testable. */
export interface InteractionTarget {
  tagName: string
  getAttribute(name: string): string | null
  closest(selector: string): InteractionTarget | null
}

export interface EnvironmentInput {
  userAgent?: string
  platform?: string
  language?: string
  viewport?: { width: number; height: number }
  url?: string
}

export interface WidgetDescriptorInput {
  id: string
  label?: string
  description?: string
}

/**
 * Event types that count as engagement for stats and ordering. Every other
 * captured type is activity: it is recorded as an event but does not move the
 * widget's rank.
 */
const ENGAGEMENT_EVENTS: ReadonlySet<string> = new Set([
  'click',
  'dblclick',
  'keydown',
  'submit',
  'change',
])

export function isEngagementEvent(type: string): boolean {
  return ENGAGEMENT_EVENTS.has(type)
}

/** Event types whose listeners should be passive to keep scrolling smooth. */
export const PASSIVE_EVENTS: ReadonlySet<string> = new Set([
  'scroll',
  'wheel',
  'touchstart',
  'touchmove',
  'pointermove',
  'mousemove',
])

/**
 * Normalises the public option at the provider boundary.
 * `undefined` and `true` keep the original behavior: clicks only, no detail.
 * `false` disables all automatic capture. Manual `recordInteraction` calls
 * keep working in every case.
 */
export function resolveAutoTrack(option?: boolean | AutoTrackOptions): ResolvedAutoTrack {
  if (option === false) {
    return { events: [], detail: false, env: false, actions: {}, dwell: false }
  }
  const base = option === undefined || option === true ? {} : option
  const events = new Set<string>()
  if (base.clicks ?? true) events.add('click')
  if (base.keyboard) events.add('keydown')
  for (const type of base.events ?? []) events.add(type)
  return {
    events: [...events],
    detail: base.detail ?? false,
    env: base.env ?? false,
    actions: base.actions ?? {},
    dwell: base.dwell ?? false,
    ...(base.network ? { network: base.network === true ? {} : base.network } : {}),
  }
}

/** Stable key so an inline but equal options object does not reinstall tracking. */
export function networkAutoTrackKey(options: NetworkAutoTrackOptions | undefined): string | undefined {
  if (options === undefined) return undefined
  return attemptSafely(() => JSON.stringify([options, options.pathNormalizer !== undefined]))
}

/** Installs opt-in network tracking and ends its causal window on every route change. */
export function startNetworkAutoTrack(
  network: NetworkAutoTrackOptions,
  runtime: NetworkAutoTrackRuntime,
  source: LocationSource,
): () => void {
  const uninstall = installNetworkAutoTrack(runtime, network)
  let seenRoute = source.getLocation().pathname
  const unsubscribe = source.subscribe(() => {
    const route = source.getLocation().pathname
    if (route === seenRoute) return
    seenRoute = route
    clearNetworkInteraction()
  })
  return () => {
    unsubscribe()
    uninstall()
  }
}

const ACTIVATION_OWNER = 'button, a[href], [role], [data-action]'
const NATIVE_ACTIVATION = 'button, a[href], input, select, textarea, summary'

/**
 * True when the target sits inside an element that already activates on
 * Enter/Space and emits a click, so a keyboard record would double count.
 */
export function isNativeActivation(target: InteractionTarget): boolean {
  return target.closest(NATIVE_ACTIVATION) !== null
}

/**
 * Builds the element descriptor for one interaction. Structural only: tag
 * name, ARIA role and a stable action name. Never text or values.
 */
export function describeInteraction(
  target: InteractionTarget,
  actions: Record<string, string> = {},
): Record<string, unknown> {
  const owner = target.closest(ACTIVATION_OWNER) ?? target
  const meta: Record<string, unknown> = {
    source: 'auto',
    element: owner.tagName.toLowerCase(),
  }
  const role = owner.getAttribute('role')
  if (role) meta.role = role

  const ownAction = owner.getAttribute('data-action')
  if (ownAction) {
    meta.action = ownAction
    return meta
  }
  for (const [selector, name] of Object.entries(actions)) {
    if (target.closest(selector)) {
      meta.action = name
      break
    }
  }
  return meta
}

/** Removes the query string and hash from a URL. */
export function stripQuery(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return url.split(/[?#]/)[0]
  }
}

/**
 * Coarse environment context. The URL keeps origin and path only, on the same
 * privacy rule as event redaction.
 */
export function describeEnvironment(input: EnvironmentInput): Record<string, unknown> {
  const meta: Record<string, unknown> = {}
  if (input.userAgent) meta.userAgent = input.userAgent
  if (input.platform) meta.platform = input.platform
  if (input.language) meta.language = input.language
  if (input.viewport) meta.viewport = `${input.viewport.width}x${input.viewport.height}`
  if (input.url) meta.url = stripQuery(input.url)
  return meta
}

/** Widget-level context for a captured event. */
export function describeWidget(
  widget: WidgetDescriptorInput,
  componentName?: string,
): Record<string, unknown> {
  const meta: Record<string, unknown> = { widgetName: widget.label ?? widget.id }
  if (componentName) meta.component = componentName
  if (widget.description) meta.description = widget.description
  return meta
}
