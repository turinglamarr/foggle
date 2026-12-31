import { attemptSafely, normalizeEventOwner, resolveOwner } from '@foggle/core'
import type { EventOwner, FogglePrimitive } from '@foggle/core'
import {
  clearNetworkInteraction,
  installNetworkAutoTrack,
  noteNetworkInteraction,
} from './networkAutoTrack.js'
import type {
  NetworkAutoTrackOptions,
  NetworkAutoTrackRuntime,
  NetworkEventEnvelope,
} from './networkAutoTrack.js'
import {
  clipUtf8Bytes,
  normalizePagePathForTelemetry,
  sanitizePageUrl,
  sanitizeReferrerOrigin,
  sanitizeRuntimeError,
  scrubSensitiveText,
  stripInvisibleCharacters,
} from './redact.js'
import {
  resolveAccessibleLabel,
  resolveAccessPoint,
  resolveInteractiveOwner,
  resolveSemanticRole,
} from './accessibleName.js'
import { describeEventTaxonomy, enrichStudioEventProperties } from './eventTaxonomy.js'
import { stampAvailableWidgetTiming } from './widgetTiming.js'
import type { WidgetTimingSnapshot } from './widgetTiming.js'
import type { InteractionTarget } from './accessibleName.js'
import type { LocationSource } from './types.js'

export type { InteractionTarget }

export interface AutoTrackInteractionDetailOptions {
  readonly elementStructure?: boolean
  readonly widgetContext?: boolean
  readonly accessibleLabel?: boolean
  readonly maximumLabelBytes?: number
}

export interface AutoTrackEnvironmentOptions {
  readonly viewport?: boolean
  readonly deviceClass?: boolean
  readonly operatingSystemFamily?: boolean
  readonly browserFamily?: boolean
  readonly localeAndTimezone?: boolean
  readonly sanitizedPageUrl?: boolean
}

export interface AutoTrackNavigationOptions {
  readonly routeTransitions?: boolean
  readonly referrerOrigin?: boolean
  readonly scrollDepthBucket?: boolean
}

export interface AutoTrackRuntimeErrorOptions {
  readonly uncaughtErrors?: boolean
  readonly unhandledRejections?: boolean
  readonly maximumErrorsPerSession?: number
}

export interface AutoTrackDwellOptions {
  readonly enabled?: boolean
  readonly minimumVisibleMilliseconds?: number
}

export interface AutoTrackOptions {
  readonly impressions?: boolean
  readonly loads?: boolean
  readonly clicks?: boolean
  readonly keyboard?: boolean
  readonly events?: readonly string[]
  readonly ignoredEventTypes?: readonly string[]
  readonly actions?: Readonly<Record<string, string>>
  readonly interactionDetail?: boolean | AutoTrackInteractionDetailOptions
  readonly coarseEnvironment?: boolean | AutoTrackEnvironmentOptions
  readonly dwellTiming?: boolean | AutoTrackDwellOptions
  readonly navigationContext?: boolean | AutoTrackNavigationOptions
  readonly webVitals?: boolean
  readonly runtimeErrors?: boolean | AutoTrackRuntimeErrorOptions
  readonly dependencyCalls?: boolean | NetworkAutoTrackOptions
  readonly allowedQueryParameters?: readonly string[]
  readonly registeredRouteTemplates?: readonly string[]
  /** @deprecated Use interactionDetail. */
  readonly detail?: boolean
  /** @deprecated Use coarseEnvironment. */
  readonly env?: boolean
  /** @deprecated Use dwellTiming. */
  readonly dwell?: boolean
  /** @deprecated Use dependencyCalls. */
  readonly network?: boolean | NetworkAutoTrackOptions
}

export interface ResolvedAutoTrack {
  readonly enabled: boolean
  readonly events: readonly string[]
  readonly impressions: boolean
  readonly loads: boolean
  readonly detail: boolean
  readonly env: boolean
  readonly dwell: boolean
  readonly actions: Readonly<Record<string, string>>
  readonly interactionDetail: Required<AutoTrackInteractionDetailOptions>
  readonly coarseEnvironment: Required<AutoTrackEnvironmentOptions>
  readonly dwellTiming: Required<AutoTrackDwellOptions>
  readonly navigationContext: Required<AutoTrackNavigationOptions>
  readonly webVitals: boolean
  readonly runtimeErrors: Required<AutoTrackRuntimeErrorOptions>
  readonly dependencyCalls?: NetworkAutoTrackOptions
  readonly network?: NetworkAutoTrackOptions
  readonly allowedQueryParameters: readonly string[]
  readonly registeredRouteTemplates?: readonly string[]
}

export interface EnvironmentInput {
  readonly userAgent?: string
  readonly platform?: string
  readonly language?: string
  readonly timezone?: string
  readonly viewport?: { readonly width: number; readonly height: number }
  readonly url?: string
  readonly title?: string
  readonly referrer?: string
  readonly previousPath?: string
  readonly userAgentMobile?: boolean
  readonly userAgentPlatform?: string
  readonly userAgentBrands?: readonly { readonly brand: string; readonly version: string }[]
}

export interface WidgetDescriptorInput {
  readonly id: string
  readonly label?: string
  readonly description?: string
}

export type DwellDurationBucket =
  | 'under_1s'
  | '1_to_3s'
  | '3_to_10s'
  | '10_to_30s'
  | '30_to_120s'
  | 'over_120s'

export type ScrollDepthBucket = 0 | 25 | 50 | 75 | 100

const ENGAGEMENT_EVENTS: ReadonlySet<string> = new Set([
  'click',
  'dblclick',
  'keydown',
  'submit',
  'change',
])

const DEFAULT_SAFE_EVENTS: ReadonlySet<string> = new Set([
  'click',
  'dblclick',
  'submit',
  'change',
  'keydown',
])

const HIGH_VOLUME_OPT_IN_EVENTS: ReadonlySet<string> = new Set([
  'keypress',
  'keyup',
  'input',
  'paste',
  'copy',
  'cut',
  'scroll',
  'pointermove',
  'mousemove',
])

export const PASSIVE_EVENTS: ReadonlySet<string> = new Set([
  'scroll',
  'wheel',
  'touchstart',
  'touchmove',
  'pointermove',
  'mousemove',
])

const ALLOWED_ARIA_ROLES: ReadonlySet<string> = new Set([
  'alert',
  'alertdialog',
  'button',
  'checkbox',
  'combobox',
  'dialog',
  'gridcell',
  'heading',
  'link',
  'listbox',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'option',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'search',
  'searchbox',
  'slider',
  'spinbutton',
  'status',
  'switch',
  'tab',
  'tablist',
  'tabpanel',
  'textbox',
  'toolbar',
  'tooltip',
  'treeitem',
])

const ACTION_TOKEN_PATTERN = /^[a-z0-9][a-z0-9_.:-]{0,63}$/
const TAG_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
const SENSITIVE_INPUT_TYPES: ReadonlySet<string> = new Set(['password', 'email', 'tel', 'hidden'])
const SENSITIVE_AUTOCOMPLETE_VALUES: ReadonlySet<string> = new Set(['one-time-code', 'current-password'])
const NATIVE_ACTIVATION = 'button, a[href], input, select, textarea, summary'
const IGNORE_SELECTOR = '[data-foggle-ignore]'
const MASK_SELECTOR = '[data-foggle-mask], [data-foggle-redact]'

const ALL_DETAIL_OFF: Required<AutoTrackInteractionDetailOptions> = {
  elementStructure: false,
  widgetContext: false,
  accessibleLabel: false,
  maximumLabelBytes: 64,
}

const ALL_ENV_OFF: Required<AutoTrackEnvironmentOptions> = {
  viewport: false,
  deviceClass: false,
  operatingSystemFamily: false,
  browserFamily: false,
  localeAndTimezone: false,
  sanitizedPageUrl: false,
}

const ALL_DWELL_OFF: Required<AutoTrackDwellOptions> = {
  enabled: false,
  minimumVisibleMilliseconds: 500,
}

const ALL_NAV_OFF: Required<AutoTrackNavigationOptions> = {
  routeTransitions: false,
  referrerOrigin: false,
  scrollDepthBucket: false,
}

const ALL_ERRORS_OFF: Required<AutoTrackRuntimeErrorOptions> = {
  uncaughtErrors: false,
  unhandledRejections: false,
  maximumErrorsPerSession: 25,
}

const DISABLED_AUTO_TRACK: ResolvedAutoTrack = {
  enabled: false,
  events: [],
  impressions: false,
  loads: false,
  detail: false,
  env: false,
  dwell: false,
  actions: {},
  interactionDetail: ALL_DETAIL_OFF,
  coarseEnvironment: ALL_ENV_OFF,
  dwellTiming: ALL_DWELL_OFF,
  navigationContext: ALL_NAV_OFF,
  webVitals: false,
  runtimeErrors: ALL_ERRORS_OFF,
  allowedQueryParameters: [],
}

export function isEngagementEvent(type: string): boolean {
  return ENGAGEMENT_EVENTS.has(type)
}

export function isNativeActivation(target: InteractionTarget): boolean {
  return target.closest(NATIVE_ACTIVATION) !== null
}

export function isIgnoredElement(target: InteractionTarget): boolean {
  return target.closest(IGNORE_SELECTOR) !== null
}

function isSensitiveFormControl(target: InteractionTarget): boolean {
  const autocomplete = (target.getAttribute('autocomplete') ?? '').trim().toLowerCase()
  if (autocomplete.startsWith('cc-') || SENSITIVE_AUTOCOMPLETE_VALUES.has(autocomplete)) return true
  if (target.closest('[contenteditable]') !== null) return true
  return false
}

export function isMaskedElement(target: InteractionTarget): boolean {
  return target.closest(MASK_SELECTOR) !== null || isSensitiveFormControl(target)
}

function resolveDetailOptions(
  primary: boolean | AutoTrackInteractionDetailOptions | undefined,
  legacy: boolean | undefined,
  defaultOn: boolean,
): Required<AutoTrackInteractionDetailOptions> {
  const effective = primary ?? legacy
  if (effective === false || (effective === undefined && !defaultOn)) return ALL_DETAIL_OFF
  const obj = typeof effective === 'object' ? effective : {}
  const maxBytes = typeof obj.maximumLabelBytes === 'number' && obj.maximumLabelBytes > 0 ? Math.min(obj.maximumLabelBytes, 64) : 64
  return {
    elementStructure: obj.elementStructure ?? true,
    widgetContext: obj.widgetContext ?? true,
    accessibleLabel: obj.accessibleLabel ?? true,
    maximumLabelBytes: maxBytes,
  }
}

function resolveEnvironmentOptions(
  primary: boolean | AutoTrackEnvironmentOptions | undefined,
  legacy: boolean | undefined,
  defaultOn: boolean,
): Required<AutoTrackEnvironmentOptions> {
  const effective = primary ?? legacy
  if (effective === false || (effective === undefined && !defaultOn)) return ALL_ENV_OFF
  const obj = typeof effective === 'object' ? effective : {}
  return {
    viewport: obj.viewport ?? true,
    deviceClass: obj.deviceClass ?? true,
    operatingSystemFamily: obj.operatingSystemFamily ?? true,
    browserFamily: obj.browserFamily ?? true,
    localeAndTimezone: obj.localeAndTimezone ?? true,
    sanitizedPageUrl: obj.sanitizedPageUrl ?? true,
  }
}

function resolveDwellOptions(
  primary: boolean | AutoTrackDwellOptions | undefined,
  legacy: boolean | undefined,
  defaultOn: boolean,
): Required<AutoTrackDwellOptions> {
  const effective = primary ?? legacy
  if (effective === false || (effective === undefined && !defaultOn)) return ALL_DWELL_OFF
  const obj = typeof effective === 'object' ? effective : {}
  return {
    enabled: obj.enabled ?? true,
    minimumVisibleMilliseconds:
      typeof obj.minimumVisibleMilliseconds === 'number' && obj.minimumVisibleMilliseconds >= 0
        ? obj.minimumVisibleMilliseconds
        : 500,
  }
}

function resolveNavigationOptions(
  option: boolean | AutoTrackNavigationOptions | undefined,
  defaultOn: boolean,
): Required<AutoTrackNavigationOptions> {
  if (option === false || (option === undefined && !defaultOn)) return ALL_NAV_OFF
  const obj = typeof option === 'object' ? option : {}
  return {
    routeTransitions: obj.routeTransitions ?? true,
    referrerOrigin: obj.referrerOrigin ?? true,
    scrollDepthBucket: obj.scrollDepthBucket ?? true,
  }
}

function resolveRuntimeErrorOptions(
  option: boolean | AutoTrackRuntimeErrorOptions | undefined,
  defaultOn: boolean,
): Required<AutoTrackRuntimeErrorOptions> {
  if (option === false || (option === undefined && !defaultOn)) return ALL_ERRORS_OFF
  const obj = typeof option === 'object' ? option : {}
  return {
    uncaughtErrors: obj.uncaughtErrors ?? true,
    unhandledRejections: obj.unhandledRejections ?? true,
    maximumErrorsPerSession:
      typeof obj.maximumErrorsPerSession === 'number' && obj.maximumErrorsPerSession > 0
        ? Math.min(Math.floor(obj.maximumErrorsPerSession), 100)
        : 25,
  }
}

function resolveDependencyCallOptions(
  primary: boolean | NetworkAutoTrackOptions | undefined,
  legacy: boolean | NetworkAutoTrackOptions | undefined,
  defaultOn: boolean,
): NetworkAutoTrackOptions | undefined {
  const effective = primary ?? legacy
  if (effective === false) return undefined
  if (effective === true) return {}
  if (typeof effective === 'object') return effective
  return defaultOn ? {} : undefined
}

function isSelectedDependencyStreamOnly(options: AutoTrackOptions): boolean {
  const dependencyRequested =
    (options.dependencyCalls !== undefined && options.dependencyCalls !== false) ||
    (options.network !== undefined && options.network !== false)
  if (!dependencyRequested) return false
  const otherKeys: readonly (keyof AutoTrackOptions)[] = [
    'impressions',
    'loads',
    'clicks',
    'keyboard',
    'events',
    'interactionDetail',
    'coarseEnvironment',
    'dwellTiming',
    'navigationContext',
    'webVitals',
    'runtimeErrors',
    'detail',
    'env',
    'dwell',
  ]
  return !otherKeys.some((key) => options[key] !== undefined && options[key] !== false)
}

function resolveEventList(options: AutoTrackOptions, defaultRich: boolean): readonly string[] {
  const ignored = new Set(options.ignoredEventTypes ?? [])
  const clicksEnabled = options.clicks ?? defaultRich
  const keyboardEnabled = options.keyboard ?? defaultRich
  const explicitEvents = options.events ?? (defaultRich ? ['submit'] : [])
  const allowedExplicit = explicitEvents.filter((type) => {
    if (ignored.has(type)) return false
    if (DEFAULT_SAFE_EVENTS.has(type)) return true
    if (HIGH_VOLUME_OPT_IN_EVENTS.has(type)) return options.events !== undefined
    return options.events !== undefined
  })
  const ordered = [
    ...(clicksEnabled && !ignored.has('click') ? ['click'] : []),
    ...(keyboardEnabled && !ignored.has('keydown') ? ['keydown'] : []),
    ...allowedExplicit,
  ]
  return [...new Set(ordered)]
}

/**
 * Resolves the public autoTrack option:
 * - undefined or false: disabled (zero listeners, observers, timers, or network hooks).
 * - true: full rich capture across all categories.
 * - object with only dependencyCalls/network enabled: selected-stream dependency capture only.
 * - object with other options: full rich capture with per-category and per-field opt-outs.
 */
export function resolveAutoTrack(option?: boolean | AutoTrackOptions): ResolvedAutoTrack {
  if (option === undefined || option === false) return DISABLED_AUTO_TRACK
  const base: AutoTrackOptions = option === true ? {} : option
  const defaultRich = !isSelectedDependencyStreamOnly(base)
  const interactionDetail = resolveDetailOptions(base.interactionDetail, base.detail, defaultRich)
  const coarseEnvironment = resolveEnvironmentOptions(base.coarseEnvironment, base.env, defaultRich)
  const dwellTiming = resolveDwellOptions(base.dwellTiming, base.dwell, defaultRich)
  const navigationContext = resolveNavigationOptions(base.navigationContext, defaultRich)
  const runtimeErrors = resolveRuntimeErrorOptions(base.runtimeErrors, defaultRich)
  const dependencyCalls = resolveDependencyCallOptions(base.dependencyCalls, base.network, defaultRich)
  const hasDetail =
    interactionDetail.elementStructure || interactionDetail.widgetContext || interactionDetail.accessibleLabel
  const hasEnv = Object.values(coarseEnvironment).some(Boolean)

  return {
    enabled: true,
    events: resolveEventList(base, defaultRich),
    impressions: base.impressions ?? defaultRich,
    loads: base.loads ?? defaultRich,
    detail: hasDetail,
    env: hasEnv,
    dwell: dwellTiming.enabled,
    actions: base.actions ?? {},
    interactionDetail,
    coarseEnvironment,
    dwellTiming,
    navigationContext,
    webVitals: base.webVitals ?? defaultRich,
    runtimeErrors,
    ...(dependencyCalls !== undefined ? { dependencyCalls, network: dependencyCalls } : {}),
    allowedQueryParameters: base.allowedQueryParameters ?? [],
    ...(base.registeredRouteTemplates ? { registeredRouteTemplates: base.registeredRouteTemplates } : {}),
  }
}

export function networkAutoTrackKey(options: NetworkAutoTrackOptions | undefined): string | undefined {
  if (options === undefined) return undefined
  return attemptSafely(() => JSON.stringify([options, options.pathNormalizer !== undefined]))
}

export function startNetworkAutoTrack(
  network: NetworkAutoTrackOptions,
  runtime: NetworkAutoTrackRuntime,
  source: LocationSource,
): () => void {
  const uninstall = installNetworkAutoTrack(runtime, network)
  const routeState = { seen: source.getLocation().pathname }
  const unsubscribe = source.subscribe(() => {
    const route = source.getLocation().pathname
    if (route === routeState.seen) return
    routeState.seen = route
    clearNetworkInteraction()
  })
  return () => {
    unsubscribe()
    uninstall()
  }
}

export function classifyDwellDurationBucket(milliseconds: number): DwellDurationBucket {
  if (milliseconds < 1_000) return 'under_1s'
  if (milliseconds < 3_000) return '1_to_3s'
  if (milliseconds < 10_000) return '3_to_10s'
  if (milliseconds < 30_000) return '10_to_30s'
  if (milliseconds < 120_000) return '30_to_120s'
  return 'over_120s'
}

export function classifyScrollDepthBucket(percent: number): ScrollDepthBucket {
  if (percent >= 100) return 100
  if (percent >= 75) return 75
  if (percent >= 50) return 50
  if (percent >= 25) return 25
  return 0
}

function classifyBrowserFamily(userAgent: string): string {
  const lower = userAgent.toLowerCase()
  if (lower.includes('edg/')) return 'edge'
  if (lower.includes('firefox/')) return 'firefox'
  if (lower.includes('chrome/') || lower.includes('crios/')) return 'chrome'
  if (lower.includes('safari/')) return 'safari'
  return 'other'
}

function brandMajorVersion(
  brands: readonly { readonly brand: string; readonly version: string }[] | undefined,
): string | undefined {
  if (brands === undefined) return undefined
  const preferred = brands.find((entry) => {
    const brand = entry.brand.toLowerCase()
    return brand !== 'chromium' && !brand.includes('not') && entry.version.length > 0
  })
  if (preferred === undefined) return undefined
  return clipUtf8Bytes(preferred.version.split('.', 1)[0] ?? preferred.version, 8)
}

function classifyBrowserMajorVersion(
  userAgent: string,
  brands: readonly { readonly brand: string; readonly version: string }[] | undefined,
): string | undefined {
  const fromBrands = brandMajorVersion(brands)
  if (fromBrands !== undefined) return fromBrands
  const matched = userAgent.match(/(?:Edg|Chrome|CriOS|Firefox|Version)\/(\d+)/)
  if (matched === null) return undefined
  return matched[1]
}

function coarsePlatform(userAgent: string, platform: string, userAgentPlatform: string | undefined): string {
  if (userAgentPlatform && userAgentPlatform.trim().length > 0) {
    return classifyOperatingSystemFamily(userAgent, userAgentPlatform)
  }
  return classifyOperatingSystemFamily(userAgent, platform)
}

function classifyMobile(
  userAgent: string,
  viewportWidth: number | undefined,
  userAgentMobile: boolean | undefined,
): boolean {
  if (userAgentMobile !== undefined) return userAgentMobile
  return classifyDeviceClass(userAgent, viewportWidth) === 'mobile'
}

function sanitizedPageTitle(title: string | undefined): string | undefined {
  if (title === undefined) return undefined
  const scrubbed = scrubSensitiveText(stripInvisibleCharacters(title).trim())
  if (scrubbed.value.length === 0) return undefined
  return clipUtf8Bytes(scrubbed.value, 128)
}

function pagePathFromUrl(
  rawUrl: string | undefined,
  registeredRouteTemplates: readonly string[] | undefined,
): string | undefined {
  if (rawUrl === undefined) return undefined
  try {
    return normalizePagePathForTelemetry(new URL(rawUrl).pathname, registeredRouteTemplates)
  } catch {
    return normalizePagePathForTelemetry(rawUrl, registeredRouteTemplates)
  }
}

function classifyOperatingSystemFamily(userAgent: string, platform: string): string {
  const combined = `${userAgent} ${platform}`.toLowerCase()
  if (combined.includes('iphone') || combined.includes('ipad') || combined.includes('ios')) return 'ios'
  if (combined.includes('android')) return 'android'
  if (combined.includes('cros')) return 'chromeos'
  if (combined.includes('mac os') || combined.includes('macintosh') || combined.includes('macos')) return 'macos'
  if (combined.includes('windows') || combined.includes('win32') || combined.includes('win64')) return 'windows'
  if (combined.includes('linux')) return 'linux'
  return 'other'
}

function classifyDeviceClass(userAgent: string, viewportWidth: number | undefined): string {
  const lower = userAgent.toLowerCase()
  if (lower.includes('ipad') || lower.includes('tablet')) return 'tablet'
  if (lower.includes('mobile') || lower.includes('iphone')) return 'mobile'
  if (viewportWidth !== undefined && viewportWidth < 768) return 'mobile'
  if (viewportWidth !== undefined && viewportWidth < 1024) return 'tablet'
  return 'desktop'
}

function classifyViewportBucket(width: number): string {
  if (width < 480) return 'xs'
  if (width < 768) return 'sm'
  if (width < 1024) return 'md'
  if (width < 1440) return 'lg'
  return 'xl'
}

function normalizePrimaryLocale(language: string): string | undefined {
  const cleaned = stripInvisibleCharacters(language).trim()
  if (cleaned.length === 0) return undefined
  return clipUtf8Bytes(cleaned, 16)
}

export function stripQuery(url: string): string {
  return sanitizePageUrl(url) ?? (url.split(/[?#]/, 1)[0] ?? url)
}

/**
 * F02 privacy-safe coarse environment descriptor.
 * Never emits raw userAgent, raw platform strings, query, hash, or exact pixel viewport.
 */
export function describeCoarseEnvironment(
  input: EnvironmentInput,
  options: AutoTrackEnvironmentOptions = {},
  urlOptions?: {
    readonly allowedQueryParameters?: readonly string[]
    readonly registeredRouteTemplates?: readonly string[]
  },
): Record<string, FogglePrimitive> {
  const userAgent = input.userAgent ?? ''
  const platform = input.platform ?? ''
  const viewportWidth = input.viewport?.width
  const viewportHeight = input.viewport?.height
  const includeDeviceClass = options.deviceClass !== false
  const includeOs = options.operatingSystemFamily !== false
  const includeBrowser = options.browserFamily !== false
  const includeViewport = options.viewport !== false && viewportWidth !== undefined && viewportHeight !== undefined
  const includeLocale = options.localeAndTimezone !== false
  const includeUrl = options.sanitizedPageUrl !== false
  const locale = includeLocale && input.language ? normalizePrimaryLocale(input.language) : undefined
  const timezone =
    includeLocale && input.timezone ? clipUtf8Bytes(stripInvisibleCharacters(input.timezone).trim(), 64) : undefined
  const pageUrl =
    includeUrl && input.url
      ? sanitizePageUrl(input.url, urlOptions?.allowedQueryParameters, urlOptions?.registeredRouteTemplates)
      : undefined
  const pagePath = includeUrl ? pagePathFromUrl(input.url, urlOptions?.registeredRouteTemplates) : undefined
  const pageTitle = includeUrl ? sanitizedPageTitle(input.title) : undefined
  const referrerOrigin = includeUrl && input.referrer ? sanitizeReferrerOrigin(input.referrer) : undefined
  const previousPath =
    includeUrl && input.previousPath
      ? normalizePagePathForTelemetry(input.previousPath, urlOptions?.registeredRouteTemplates)
      : undefined
  const browserMajorVersion = includeBrowser
    ? classifyBrowserMajorVersion(userAgent, input.userAgentBrands)
    : undefined
  const coarseOs =
    includeOs && (userAgent || platform || input.userAgentPlatform)
      ? coarsePlatform(userAgent, platform, input.userAgentPlatform)
      : undefined

  return {
    ...(includeDeviceClass ? { device_class: classifyDeviceClass(userAgent, viewportWidth) } : {}),
    ...(coarseOs ? { operating_system_family: coarseOs, platform: coarseOs } : {}),
    ...(includeBrowser && userAgent ? { browser_family: classifyBrowserFamily(userAgent) } : {}),
    ...(browserMajorVersion ? { browser_major_version: browserMajorVersion } : {}),
    ...(includeDeviceClass ? { mobile: classifyMobile(userAgent, viewportWidth, input.userAgentMobile) } : {}),
    ...(includeViewport ? { viewport_bucket: classifyViewportBucket(viewportWidth) } : {}),
    ...(locale ? { locale } : {}),
    ...(timezone ? { timezone } : {}),
    ...(pageUrl ? { page_url: pageUrl } : {}),
    ...(pagePath ? { page_path: pagePath } : {}),
    ...(pageTitle ? { page_title: pageTitle } : {}),
    ...(referrerOrigin ? { referrer_origin: referrerOrigin } : {}),
    ...(previousPath ? { previous_path: previousPath } : {}),
  }
}

export function readBrowserEnvironment(): EnvironmentInput {
  if (typeof navigator === 'undefined') return {}
  const browserNavigator = navigator as Navigator & {
    userAgentData?: {
      platform?: string
      mobile?: boolean
      brands?: readonly { readonly brand: string; readonly version: string }[]
    }
  }
  const timezone = attemptSafely(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const userAgentData = browserNavigator.userAgentData
  return {
    userAgent: browserNavigator.userAgent,
    platform: userAgentData?.platform ?? browserNavigator.platform,
    language: browserNavigator.language,
    ...(userAgentData?.mobile !== undefined ? { userAgentMobile: userAgentData.mobile } : {}),
    ...(userAgentData?.platform ? { userAgentPlatform: userAgentData.platform } : {}),
    ...(userAgentData?.brands ? { userAgentBrands: userAgentData.brands } : {}),
    ...(timezone ? { timezone } : {}),
    ...(typeof document !== 'undefined' ? { title: document.title, referrer: document.referrer } : {}),
    ...(typeof window !== 'undefined'
      ? {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          url: window.location.href,
        }
      : {}),
  }
}

export function describeBrowserAmbientContext(
  previousPath?: string,
  urlOptions?: {
    readonly allowedQueryParameters?: readonly string[]
    readonly registeredRouteTemplates?: readonly string[]
  },
): Record<string, FogglePrimitive> {
  return describeCoarseEnvironment(
    {
      ...readBrowserEnvironment(),
      ...(previousPath ? { previousPath } : {}),
    },
    {},
    urlOptions,
  )
}

/** Backward-compatible alias for describeCoarseEnvironment. */
export const describeEnvironment = describeCoarseEnvironment

function normalizeActionToken(rawAction: string | null): string | undefined {
  if (!rawAction) return undefined
  const cleaned = stripInvisibleCharacters(rawAction).trim().toLowerCase()
  return ACTION_TOKEN_PATTERN.test(cleaned) ? cleaned : undefined
}

function normalizeInputType(owner: InteractionTarget): string | undefined {
  if (owner.tagName.toLowerCase() !== 'input') return undefined
  const rawType = (owner.getAttribute('type') ?? 'text').trim().toLowerCase()
  if (SENSITIVE_INPUT_TYPES.has(rawType)) return 'sensitive'
  return ACTION_TOKEN_PATTERN.test(rawType) ? rawType : 'text'
}

function resolveActionName(
  target: InteractionTarget,
  owner: InteractionTarget,
  actions: Readonly<Record<string, string>>,
): string | undefined {
  const ownAction = normalizeActionToken(owner.getAttribute('data-action'))
  if (ownAction !== undefined) return ownAction
  const matched = Object.entries(actions).find(([selector]) => target.closest(selector) !== null)
  return matched ? normalizeActionToken(matched[1]) : undefined
}

function resolveInteractionLabel(
  owner: InteractionTarget,
  detailOptions: AutoTrackInteractionDetailOptions,
): { readonly label?: string; readonly redactedLabel: boolean } {
  if (detailOptions.accessibleLabel === false) return { redactedLabel: false }
  return resolveAccessibleLabel(owner, detailOptions.maximumLabelBytes ?? 64)
}

export interface DescribedInteractionResult {
  readonly properties: Record<string, FogglePrimitive>
  readonly redacted: readonly string[]
}

export function describeInteractionWithRedaction(
  target: InteractionTarget,
  actions: Readonly<Record<string, string>> = {},
  detailOptions: AutoTrackInteractionDetailOptions = {},
): DescribedInteractionResult {
  if (isMaskedElement(target)) {
    return {
      properties: {
        source: 'auto',
        element: 'masked',
        role: 'masked',
        action: 'masked',
      },
      redacted: ['dom_redacted'],
    }
  }
  const owner = resolveInteractiveOwner(target)
  const rawTag = owner.tagName.toLowerCase()
  const element = TAG_NAME_PATTERN.test(rawTag) ? rawTag : 'element'
  const includeStructure = detailOptions.elementStructure !== false
  const role = includeStructure ? resolveSemanticRole(owner, ALLOWED_ARIA_ROLES) : undefined
  const action = includeStructure ? resolveActionName(target, owner, actions) : undefined
  const inputType = includeStructure ? normalizeInputType(owner) : undefined
  const accessibleLabel = resolveInteractionLabel(owner, detailOptions)

  return {
    properties: {
      source: 'auto',
      ...(includeStructure ? { element } : {}),
      ...(role ? { role } : {}),
      ...(action ? { action } : {}),
      ...(inputType ? { input_type: inputType } : {}),
      ...(accessibleLabel.label ? { accessible_label: accessibleLabel.label } : {}),
    },
    redacted: accessibleLabel.redactedLabel ? ['accessible_label'] : [],
  }
}

export function describeInteraction(
  target: InteractionTarget,
  actions: Readonly<Record<string, string>> = {},
  detailOptions: AutoTrackInteractionDetailOptions = {},
): Record<string, FogglePrimitive> {
  return describeInteractionWithRedaction(target, actions, detailOptions).properties
}

export function describeWidget(
  widget: WidgetDescriptorInput,
  componentName?: string,
): Record<string, FogglePrimitive> {
  const rawName = stripInvisibleCharacters(widget.label ?? widget.id).trim()
  const safeWidgetName = clipUtf8Bytes(scrubSensitiveText(rawName).value || widget.id, 64)
  const safeComponent =
    componentName ? clipUtf8Bytes(stripInvisibleCharacters(componentName).trim(), 64) : undefined
  return {
    widgetName: safeWidgetName,
    ...(safeComponent ? { component: safeComponent } : {}),
  }
}

// --- Deterministic two-layer DOM dedup + framework-agnostic WebAutoTracker ---

interface ClaimedDomEvent {
  readonly trackerId: symbol
  readonly flush: () => void
  readonly suppress: () => void
}

const claimedDomEvents = new WeakMap<Event, ClaimedDomEvent>()

function createSuppressedClaim(trackerId: symbol): ClaimedDomEvent {
  return {
    trackerId,
    flush: () => undefined,
    suppress: () => undefined,
  }
}

const registeredActiveInteractionSuppressors: { current: readonly (() => void)[] } = { current: [] }
const activeDispatchStacks: { current: readonly { events: readonly Event[] }[] } = { current: [] }

function liveDispatchEvents(events: readonly Event[]): readonly Event[] {
  return events.filter((event) => event.eventPhase !== Event.NONE)
}

/** Test-visible snapshot of every tracker dispatch stack, including finished events still retained. */
export function readActiveDispatchEvents(): readonly Event[] {
  return activeDispatchStacks.current.flatMap((stack) => stack.events)
}

const SUPPRESS_ACTIVE_INTERACTION_KEY = Symbol.for('foggle.suppressActiveInteraction')

/** Claims the DOM event currently being dispatched so a synchronous manual call is not also auto-tracked. */
export function suppressActiveInteraction(): void {
  registeredActiveInteractionSuppressors.current.forEach((suppress) => suppress())
}

Object.defineProperty(globalThis, SUPPRESS_ACTIVE_INTERACTION_KEY, {
  value: suppressActiveInteraction,
  configurable: true,
})

/** Marks a DOM event as already handled by manual instrumentation so autoTrack never double-emits. */
export function markManualInteractionForEvent(event: Event): void {
  const existing = claimedDomEvents.get(event)
  if (existing) {
    existing.suppress()
    return
  }
  claimedDomEvents.set(event, createSuppressedClaim(Symbol('manual')))
}

export interface WebAutoTrackConfiguration {
  readonly autoTrack?: boolean | AutoTrackOptions
  readonly owner?: EventOwner
  readonly consent?: boolean | (() => boolean)
}

export interface WebAutoTrackInteractionPayload {
  readonly eventType: string
  readonly isEngagement: boolean
  readonly widgetId?: string
  readonly slotName?: string
  readonly position?: number
  readonly owner?: EventOwner
  readonly properties: Record<string, FogglePrimitive>
  readonly redacted: readonly string[]
}

export interface WebAutoTrackRuntime {
  readonly emitInteraction?: (payload: WebAutoTrackInteractionPayload) => void
  readonly emitEvent: (
    event: string,
    properties: Record<string, FogglePrimitive>,
    envelope?: NetworkEventEnvelope & { readonly redacted?: readonly string[] },
  ) => void
  readonly readEventConsent: () => boolean
  readonly readSessionIdentifier: () => string | undefined
  readonly readRedactedFields: () => readonly string[]
  readonly readIdentityGeneration: () => number
  readonly readRoute: () => string
  readonly locationSource?: LocationSource
  readonly resolveWidgetMeta?: (widgetId: string) => Record<string, FogglePrimitive> | undefined
  readonly resolveWidgetTiming?: (widgetId: string) => WidgetTimingSnapshot | undefined
  readonly observeVitals?: () => () => void
  readonly onConsentRevoked?: () => void
}

export interface WebAutoTracker {
  update(configuration: WebAutoTrackConfiguration): void
  revokeConsent(): void
  destroy(): void
  suppressActiveInteraction(): void
}

function shouldSkipKeydown(event: Event): boolean {
  const keyboardEvent = event as KeyboardEvent
  if (keyboardEvent.repeat) return true
  if (keyboardEvent.key !== 'Enter' && keyboardEvent.key !== ' ') return true
  return event.target instanceof Element && isNativeActivation(event.target)
}

function readElementContext(
  target: Element,
  defaultOwner: EventOwner | undefined,
): {
  readonly widgetId?: string
  readonly slotName?: string
  readonly position?: number
  readonly owner?: EventOwner
} {
  const widgetNode = target.closest('[data-foggle-widget]')
  const slotNode = target.closest('[data-foggle-slot]')
  const ownerNode = target.closest('[data-foggle-owner]')
  const widgetId = widgetNode?.getAttribute('data-foggle-widget') ?? undefined
  const slotName =
    widgetNode?.getAttribute('data-foggle-slot') ??
    slotNode?.getAttribute('data-foggle-slot') ??
    undefined
  const rawPosition = widgetNode?.getAttribute('data-foggle-position')
  const parsedPosition = rawPosition !== null && rawPosition !== undefined ? Number(rawPosition) : NaN
  const position = Number.isInteger(parsedPosition) && parsedPosition >= 0 ? parsedPosition : undefined
  const owner = resolveOwner(defaultOwner, ownerNode?.getAttribute('data-foggle-owner') ?? undefined)
  return {
    ...(widgetId ? { widgetId } : {}),
    ...(slotName ? { slotName } : {}),
    ...(position !== undefined ? { position } : {}),
    ...(owner ? { owner } : {}),
  }
}

function currentScrollDepthPercent(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0
  const root = document.documentElement
  const scrollable = Math.max(1, root.scrollHeight - window.innerHeight)
  const ratio = Math.min(1, Math.max(0, window.scrollY / scrollable))
  return Math.round(ratio * 100)
}

export function createWebAutoTracker(
  runtime: WebAutoTrackRuntime,
  initialConfiguration: WebAutoTrackConfiguration,
): WebAutoTracker {
  const trackerId = Symbol('foggle-web-autotrack')
  const state = {
    configuration: initialConfiguration,
    resolved: resolveAutoTrack(initialConfiguration.autoTrack),
    consentGeneration: 0,
    revoked: false,
    destroyed: false,
    errorCount: 0,
    maxScrollPercent: 0,
    dwellStartedAt: undefined as number | undefined,
    dwellGeneration: 0,
    dwellRoute: '',
    previousPath: undefined as string | undefined,
    cleanup: (() => undefined) as () => void,
    installed: false,
  }
  const activeDispatchStack: { events: readonly Event[] } = { events: [] }
  activeDispatchStacks.current = [...activeDispatchStacks.current, activeDispatchStack]
  const pendingClaims = new Set<ClaimedDomEvent>()

  const configuredConsentGranted = (): boolean => {
    const configured = state.configuration.consent
    if (typeof configured === 'function') return configured()
    return configured !== false
  }

  const hasConsent = (): boolean => {
    if (state.destroyed || state.revoked) return false
    if (!configuredConsentGranted()) return false
    return runtime.readEventConsent()
  }

  const consentDenied = (): boolean => !configuredConsentGranted() || !runtime.readEventConsent()

  const emitTrackedEvent = (
    event: string,
    properties: Record<string, FogglePrimitive>,
    envelope?: NetworkEventEnvelope & { readonly redacted?: readonly string[] },
  ): void => {
    const ambient = state.resolved.env
      ? describeCoarseEnvironment(
          { ...readBrowserEnvironment(), ...(state.previousPath ? { previousPath: state.previousPath } : {}) },
          state.resolved.coarseEnvironment,
          {
            allowedQueryParameters: state.resolved.allowedQueryParameters,
            registeredRouteTemplates: state.resolved.registeredRouteTemplates,
          },
        )
      : {}
    runtime.emitEvent(event, enrichStudioEventProperties(event, properties, ambient), envelope)
  }

  const dropPendingClaims = (): void => {
    const snapshot = [...pendingClaims]
    snapshot.forEach((claim) => claim.suppress())
    pendingClaims.clear()
  }

  const pruneFinishedDispatchEvents = (): void => {
    activeDispatchStack.events = liveDispatchEvents(activeDispatchStack.events)
  }

  const flushPendingClaims = (): void => {
    const snapshot = [...pendingClaims]
    snapshot.forEach((claim) => claim.flush())
    pruneFinishedDispatchEvents()
  }

  const resetDwellAccumulator = (): void => {
    state.dwellStartedAt = undefined
    state.dwellGeneration = state.consentGeneration
  }

  const flushRouteDwell = (routeForFlush: string): void => {
    const resolved = state.resolved
    if (!resolved.dwellTiming.enabled || state.dwellStartedAt === undefined) return
    const startedAt = state.dwellStartedAt
    const startedDwellGeneration = state.dwellGeneration
    state.dwellStartedAt = undefined
    if (startedDwellGeneration !== state.consentGeneration || !hasConsent()) return
    const elapsedMilliseconds = Date.now() - startedAt
    if (elapsedMilliseconds < resolved.dwellTiming.minimumVisibleMilliseconds) return
    const normalizedRoute = normalizePagePathForTelemetry(routeForFlush, resolved.registeredRouteTemplates)
    emitTrackedEvent(
      '$interaction',
      {
        interaction_type: 'dwell',
        dwell_duration_bucket: classifyDwellDurationBucket(elapsedMilliseconds),
        route: normalizedRoute,
      },
      { ...(state.configuration.owner ? { owner: normalizeEventOwner(state.configuration.owner) } : {}) },
    )
  }

  const flushScrollDepth = (routeForFlush: string): void => {
    if (!state.resolved.navigationContext.scrollDepthBucket || !hasConsent()) return
    const normalizedRoute = normalizePagePathForTelemetry(routeForFlush, state.resolved.registeredRouteTemplates)
    emitTrackedEvent(
      '$interaction',
      {
        interaction_type: 'scroll',
        scroll_depth_percent_bucket: classifyScrollDepthBucket(state.maxScrollPercent),
        route: normalizedRoute,
      },
      { ...(state.configuration.owner ? { owner: normalizeEventOwner(state.configuration.owner) } : {}) },
    )
    state.maxScrollPercent = 0
  }

  const buildPayload = (event: Event, eventType: string, target: Element): WebAutoTrackInteractionPayload => {
    const resolved = state.resolved
    const context = readElementContext(target, state.configuration.owner)
    const detail = resolved.detail
      ? describeInteractionWithRedaction(target, resolved.actions, resolved.interactionDetail)
      : { properties: { source: 'auto' } as Record<string, FogglePrimitive>, redacted: [] as readonly string[] }
    const widgetMeta =
      resolved.interactionDetail.widgetContext && context.widgetId
        ? (runtime.resolveWidgetMeta?.(context.widgetId) ?? {})
        : {}
    const envMeta = resolved.env
      ? describeCoarseEnvironment(
          { ...readBrowserEnvironment(), ...(state.previousPath ? { previousPath: state.previousPath } : {}) },
          resolved.coarseEnvironment,
          {
            allowedQueryParameters: resolved.allowedQueryParameters,
            registeredRouteTemplates: resolved.registeredRouteTemplates,
          },
        )
      : {}
    const keyMeta: Record<string, FogglePrimitive> =
      eventType === 'keydown' ? { key: (event as KeyboardEvent).key } : {}
    const route = normalizePagePathForTelemetry(runtime.readRoute(), resolved.registeredRouteTemplates)
    const accessPoint = resolved.detail ? resolveAccessPoint(target) : undefined
    const assembled = {
      ...envMeta,
      ...widgetMeta,
      ...detail.properties,
      ...keyMeta,
    }
    const taxonomy = describeEventTaxonomy({
      event: '$interaction',
      interactionType: eventType,
      route,
      ...(context.widgetId ? { widget: context.widgetId } : {}),
      ...(typeof assembled.role === 'string' ? { role: assembled.role } : {}),
      ...(typeof assembled.element === 'string' ? { element: assembled.element } : {}),
      ...(typeof assembled.action === 'string' ? { actionToken: assembled.action } : {}),
      ...(typeof assembled.accessible_label === 'string' ? { accessibleLabel: assembled.accessible_label } : {}),
      ...(accessPoint ? { accessPoint } : {}),
    })
    return {
      eventType,
      isEngagement: isEngagementEvent(eventType),
      ...context,
      properties: stampAvailableWidgetTiming(
        enrichStudioEventProperties('$interaction', { ...assembled, route, ...taxonomy }, envMeta),
        context.widgetId,
        context.widgetId ? runtime.resolveWidgetTiming?.(context.widgetId) : undefined,
      ),
      redacted: detail.redacted,
    }
  }

  const emitInteractionPayload = (payload: WebAutoTrackInteractionPayload, capturedConsentGeneration: number): void => {
    if (capturedConsentGeneration !== state.consentGeneration || !hasConsent()) return
    noteNetworkInteraction(payload.owner)
    if (runtime.emitInteraction) {
      runtime.emitInteraction(payload)
      return
    }
    const normalizedRoute = normalizePagePathForTelemetry(
      runtime.readRoute(),
      state.resolved.registeredRouteTemplates,
    )
    emitTrackedEvent(
      '$interaction',
      stampAvailableWidgetTiming(
        {
          interaction_type: payload.eventType,
          route: normalizedRoute,
          ...(payload.widgetId ? { widget: payload.widgetId } : {}),
          ...(payload.slotName ? { slot: payload.slotName } : {}),
          ...(payload.position !== undefined ? { position: payload.position } : {}),
          ...payload.properties,
        },
        payload.widgetId,
        payload.widgetId ? runtime.resolveWidgetTiming?.(payload.widgetId) : undefined,
      ),
      {
        ...(payload.owner ? { owner: payload.owner } : {}),
        ...(payload.redacted.length > 0 ? { redacted: payload.redacted } : {}),
      },
    )
  }

  const installCapture = (): (() => void) => {
    const resolved = state.resolved
    if (!resolved.enabled || typeof window === 'undefined' || typeof document === 'undefined' || !hasConsent()) {
      state.installed = false
      return () => undefined
    }
    state.installed = true
    const cleanupList = { items: [] as readonly (() => void)[] }
    const addCleanup = (cleanup: () => void): void => {
      cleanupList.items = [...cleanupList.items, cleanup]
    }
    const controller = new AbortController()
    const signal = controller.signal

    // Two-layer deterministic DOM capture: document capture WeakMap<Event> + window bubble + setTimeout(0) + pagehide
    resolved.events.forEach((eventType) => {
      const captureListener = (event: Event): void => {
        activeDispatchStack.events = [...liveDispatchEvents(activeDispatchStack.events), event]
        if (!hasConsent()) return
        if (claimedDomEvents.has(event)) return
        const target = event.target
        if (!(target instanceof Element)) return
        if (isIgnoredElement(target)) {
          claimedDomEvents.set(event, createSuppressedClaim(trackerId))
          return
        }
        if (eventType === 'keydown' && shouldSkipKeydown(event)) return
        const capturedConsentGeneration = state.consentGeneration
        const payload = buildPayload(event, eventType, target)
        const claimState = {
          status: 'pending' as 'pending' | 'flushed' | 'suppressed',
          timerId: undefined as ReturnType<typeof setTimeout> | undefined,
        }
        const claim: ClaimedDomEvent = {
          trackerId,
          flush: () => {
            if (claimState.status !== 'pending') return
            claimState.status = 'flushed'
            if (claimState.timerId !== undefined) clearTimeout(claimState.timerId)
            pendingClaims.delete(claim)
            emitInteractionPayload(payload, capturedConsentGeneration)
          },
          suppress: () => {
            if (claimState.status !== 'pending') return
            claimState.status = 'suppressed'
            if (claimState.timerId !== undefined) clearTimeout(claimState.timerId)
            pendingClaims.delete(claim)
          },
        }
        claimState.timerId = setTimeout(() => {
          pruneFinishedDispatchEvents()
          claim.flush()
        }, 0)
        claimedDomEvents.set(event, claim)
        pendingClaims.add(claim)
      }

      const bubbleListener = (event: Event): void => {
        activeDispatchStack.events = liveDispatchEvents(
          activeDispatchStack.events.filter((activeEvent) => activeEvent !== event),
        )
        const claim = claimedDomEvents.get(event)
        if (!claim || claim.trackerId !== trackerId) return
        claim.flush()
      }

      document.addEventListener(eventType, captureListener, {
        capture: true,
        passive: PASSIVE_EVENTS.has(eventType),
        signal,
      })
      window.addEventListener(eventType, bubbleListener, {
        capture: false,
        passive: PASSIVE_EVENTS.has(eventType),
        signal,
      })
    })

    // Pagehide flushes any pending capture claims (e.g. stopPropagation before navigation) + dwell + scroll
    window.addEventListener(
      'pagehide',
      () => {
        flushPendingClaims()
        const route = state.dwellRoute || runtime.readRoute()
        flushRouteDwell(route)
        flushScrollDepth(route)
      },
      { signal },
    )

    // Scroll depth tracking
    if (resolved.navigationContext.scrollDepthBucket) {
      state.maxScrollPercent = currentScrollDepthPercent()
      window.addEventListener(
        'scroll',
        () => {
          const depth = currentScrollDepthPercent()
          if (depth > state.maxScrollPercent) state.maxScrollPercent = depth
        },
        { passive: true, signal },
      )
    }

    // Route dwell + visibility tracking (F08 consent-generation stamped)
    if (resolved.dwellTiming.enabled) {
      state.dwellRoute = runtime.readRoute()
      state.dwellStartedAt = document.visibilityState === 'visible' ? Date.now() : undefined
      state.dwellGeneration = state.consentGeneration
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.visibilityState === 'hidden') {
            flushRouteDwell(state.dwellRoute || runtime.readRoute())
            return
          }
          if (!hasConsent()) return
          state.dwellRoute = runtime.readRoute()
          state.dwellStartedAt = Date.now()
          state.dwellGeneration = state.consentGeneration
        },
        { signal },
      )
    }

    // SPA route transitions + referrer origin
    if (resolved.navigationContext.routeTransitions && runtime.locationSource) {
      const routeTracker = { previous: runtime.locationSource.getLocation().pathname }
      const unsubscribe = runtime.locationSource.subscribe(() => {
        const nextRoute = runtime.locationSource?.getLocation().pathname ?? runtime.readRoute()
        if (nextRoute === routeTracker.previous) return
        flushRouteDwell(routeTracker.previous)
        flushScrollDepth(routeTracker.previous)
        state.previousPath = normalizePagePathForTelemetry(
          routeTracker.previous,
          resolved.registeredRouteTemplates,
        )
        routeTracker.previous = nextRoute
        state.dwellRoute = nextRoute
        state.dwellStartedAt = document.visibilityState === 'visible' && hasConsent() ? Date.now() : undefined
        state.dwellGeneration = state.consentGeneration
        if (!hasConsent()) return
        const referrerOrigin = resolved.navigationContext.referrerOrigin
          ? sanitizeReferrerOrigin(document.referrer)
          : undefined
        emitTrackedEvent(
          '$navigation',
          {
            route: normalizePagePathForTelemetry(nextRoute, resolved.registeredRouteTemplates),
            ...(referrerOrigin ? { referrer_origin: referrerOrigin } : {}),
          },
          { ...(state.configuration.owner ? { owner: normalizeEventOwner(state.configuration.owner) } : {}) },
        )
      })
      addCleanup(unsubscribe)
    }

    // Runtime errors & unhandled promise rejections (F06 scrubbed)
    if (resolved.runtimeErrors.uncaughtErrors) {
      window.addEventListener(
        'error',
        (event: Event) => {
          const errorEvent = event as ErrorEvent
          if (!hasConsent() || state.errorCount >= resolved.runtimeErrors.maximumErrorsPerSession) return
          state.errorCount += 1
          const sanitized = sanitizeRuntimeError({
            name: errorEvent.error instanceof Error ? errorEvent.error.name : 'Error',
            message: errorEvent.error instanceof Error ? errorEvent.error.message : errorEvent.message,
            filename: errorEvent.filename,
            lineNumber: errorEvent.lineno,
            columnNumber: errorEvent.colno,
          })
          emitTrackedEvent(
            '$error',
            {
              ...sanitized,
              route: normalizePagePathForTelemetry(runtime.readRoute(), resolved.registeredRouteTemplates),
            },
            { ...(state.configuration.owner ? { owner: normalizeEventOwner(state.configuration.owner) } : {}) },
          )
        },
        { signal },
      )
    }

    if (resolved.runtimeErrors.unhandledRejections) {
      window.addEventListener(
        'unhandledrejection',
        (event: Event) => {
          const rejectionEvent = event as PromiseRejectionEvent
          if (!hasConsent() || state.errorCount >= resolved.runtimeErrors.maximumErrorsPerSession) return
          state.errorCount += 1
          const reason = rejectionEvent.reason
          const sanitized = sanitizeRuntimeError({
            name: reason instanceof Error ? reason.name : 'Error',
            message: reason instanceof Error ? reason.message : 'Unhandled promise rejection',
          })
          emitTrackedEvent(
            '$error',
            {
              ...sanitized,
              route: normalizePagePathForTelemetry(runtime.readRoute(), resolved.registeredRouteTemplates),
            },
            { ...(state.configuration.owner ? { owner: normalizeEventOwner(state.configuration.owner) } : {}) },
          )
        },
        { signal },
      )
    }

    // Header-free browser dependency calls
    if (resolved.dependencyCalls !== undefined) {
      const stopNetwork = runtime.locationSource
        ? startNetworkAutoTrack(
            resolved.dependencyCalls,
            {
              emit: (event, properties, envelope) => emitTrackedEvent(event, properties, envelope),
              readEventConsent: hasConsent,
              readSessionIdentifier: runtime.readSessionIdentifier,
              readRedactedFields: runtime.readRedactedFields,
              readIdentityGeneration: () => runtime.readIdentityGeneration() + state.consentGeneration,
              readRoute: runtime.readRoute,
              readOwner: () => normalizeEventOwner(state.configuration.owner),
            },
            runtime.locationSource,
          )
        : installNetworkAutoTrack(
            {
              emit: (event, properties, envelope) => emitTrackedEvent(event, properties, envelope),
              readEventConsent: hasConsent,
              readSessionIdentifier: runtime.readSessionIdentifier,
              readRedactedFields: runtime.readRedactedFields,
              readIdentityGeneration: () => runtime.readIdentityGeneration() + state.consentGeneration,
              readRoute: runtime.readRoute,
              readOwner: () => normalizeEventOwner(state.configuration.owner),
            },
            resolved.dependencyCalls,
          )
      addCleanup(stopNetwork)
    }

    // Core Web Vitals hook (optional host observer)
    if (resolved.webVitals && runtime.observeVitals) {
      addCleanup(runtime.observeVitals())
    }

    return () => {
      controller.abort()
      cleanupList.items.forEach((cleanup) => attemptSafely(cleanup))
    }
  }

  const uninstallCapture = (): void => {
    state.cleanup()
    state.cleanup = () => undefined
    state.installed = false
    activeDispatchStack.events = []
  }

  const suppressActiveInteractionForTracker = (): void => {
    pruneFinishedDispatchEvents()
    const activeEvent = activeDispatchStack.events[activeDispatchStack.events.length - 1]
    if (activeEvent === undefined) return
    const claim = claimedDomEvents.get(activeEvent)
    if (claim === undefined) {
      claimedDomEvents.set(activeEvent, createSuppressedClaim(trackerId))
      return
    }
    claim.suppress()
  }

  registeredActiveInteractionSuppressors.current = [
    ...registeredActiveInteractionSuppressors.current,
    suppressActiveInteractionForTracker,
  ]

  state.cleanup = installCapture()

  return {
    update(nextConfiguration: WebAutoTrackConfiguration): void {
      if (state.destroyed) return
      const nextResolved = resolveAutoTrack(nextConfiguration.autoTrack)
      state.configuration = nextConfiguration
      if (consentDenied()) {
        uninstallCapture()
        dropPendingClaims()
        state.resolved = nextResolved
        return
      }
      state.revoked = false
      const resolvedChanged = JSON.stringify(nextResolved) !== JSON.stringify(state.resolved)
      if (resolvedChanged && state.installed) uninstallCapture()
      if (resolvedChanged) dropPendingClaims()
      state.resolved = nextResolved
      if (!state.installed) state.cleanup = installCapture()
    },
    revokeConsent(): void {
      state.revoked = true
      state.consentGeneration += 1
      dropPendingClaims()
      resetDwellAccumulator()
      clearNetworkInteraction()
      uninstallCapture()
      runtime.onConsentRevoked?.()
    },
    destroy(): void {
      if (state.destroyed) return
      state.destroyed = true
      dropPendingClaims()
      resetDwellAccumulator()
      uninstallCapture()
      registeredActiveInteractionSuppressors.current = registeredActiveInteractionSuppressors.current.filter(
        (suppress) => suppress !== suppressActiveInteractionForTracker,
      )
      activeDispatchStacks.current = activeDispatchStacks.current.filter((stack) => stack !== activeDispatchStack)
    },
    suppressActiveInteraction: suppressActiveInteractionForTracker,
  }
}
