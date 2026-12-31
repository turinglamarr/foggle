import { clipUtf8Bytes, scrubSensitiveText, stripInvisibleCharacters } from './redact.js'

export interface InteractionTarget {
  readonly tagName: string
  getAttribute(name: string): string | null
  closest(selector: string): InteractionTarget | null
}

export interface AccessibleLabelResult {
  readonly label?: string
  readonly redactedLabel: boolean
}

interface AccessibleChildNode {
  readonly nodeType?: number
  readonly textContent?: string | null
  readonly tagName?: string
  getAttribute?(name: string): string | null
  closest?(selector: string): InteractionTarget | null
  readonly parentElement?: InteractionTarget | null
  readonly childNodes?: ArrayLike<AccessibleChildNode>
  readonly ownerDocument?: AccessibleDocument | null
  readonly id?: string
}

interface AccessibleDocument {
  getElementById(elementId: string): InteractionTarget | null
  querySelectorAll?(selectors: string): ArrayLike<InteractionTarget>
}

interface AccessibleControl extends InteractionTarget {
  readonly labels?: ArrayLike<InteractionTarget> | null
  readonly parentElement?: InteractionTarget | null
  readonly childNodes?: ArrayLike<AccessibleChildNode>
  readonly ownerDocument?: AccessibleDocument | null
  readonly id?: string
}

const INTERACTIVE_ROLE_NAMES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'option',
  'switch',
  'checkbox',
  'radio',
])

const IMPLICIT_ROLE_BY_TAG: Readonly<Record<string, string>> = {
  button: 'button',
  textarea: 'textbox',
  nav: 'navigation',
  dialog: 'dialog',
  summary: 'button',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
}

const IMPLICIT_ROLE_BY_INPUT_TYPE: Readonly<Record<string, string>> = {
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  search: 'searchbox',
}

const SKIPPED_TEXT_TAGS: ReadonlySet<string> = new Set(['script', 'style', 'noscript'])
const FORM_CONTROL_TAGS: ReadonlySet<string> = new Set(['input', 'textarea', 'select'])
const TEXT_NODE = 3

function asAccessibleControl(target: InteractionTarget): AccessibleControl {
  return target as AccessibleControl
}

function tagNameOf(target: InteractionTarget): string {
  return target.tagName.toLowerCase()
}

function attributeOf(target: InteractionTarget, name: string): string | null {
  return target.getAttribute(name)
}

function parentElementOf(target: InteractionTarget): InteractionTarget | null {
  return asAccessibleControl(target).parentElement ?? null
}

function ownerDocumentOf(target: InteractionTarget): AccessibleDocument | undefined {
  const owned = asAccessibleControl(target).ownerDocument
  if (owned) return owned
  if (typeof document === 'undefined') return undefined
  return document
}

function isIgnoredNode(target: InteractionTarget): boolean {
  return target.closest('[data-foggle-ignore]') !== null
}

function isMaskedNode(target: InteractionTarget): boolean {
  return target.closest('[data-foggle-mask], [data-foggle-redact]') !== null
}

function isWidgetOrSlotBoundary(target: InteractionTarget): boolean {
  return attributeOf(target, 'data-foggle-widget') !== null || attributeOf(target, 'data-foggle-slot') !== null
}

function interactiveRoleOf(target: InteractionTarget): string | undefined {
  const rawRole = attributeOf(target, 'role')
  if (!rawRole) return undefined
  const cleaned = stripInvisibleCharacters(rawRole).trim().toLowerCase()
  return INTERACTIVE_ROLE_NAMES.has(cleaned) ? cleaned : undefined
}

function isInteractiveOwner(target: InteractionTarget): boolean {
  const tag = tagNameOf(target)
  if (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'summary') {
    return true
  }
  if (tag === 'a' && attributeOf(target, 'href') !== null) return true
  if (interactiveRoleOf(target) !== undefined) return true
  if (attributeOf(target, 'data-action') !== null) return true
  return attributeOf(target, 'data-foggle-label') !== null
}

function walkInteractiveOwner(node: InteractionTarget, startedAt: InteractionTarget): InteractionTarget | undefined {
  if (isInteractiveOwner(node)) return node
  if (node !== startedAt && (isIgnoredNode(node) || isWidgetOrSlotBoundary(node))) return undefined
  const parent = parentElementOf(node)
  if (parent === null) return undefined
  return walkInteractiveOwner(parent, startedAt)
}

export function resolveInteractiveOwner(target: InteractionTarget): InteractionTarget {
  const walked = walkInteractiveOwner(target, target)
  if (walked !== undefined) return walked
  if (parentElementOf(target) !== null) return target
  return target.closest(
    'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], [data-action], [data-foggle-label]',
  ) ?? target
}

function implicitInputRole(target: InteractionTarget): string | undefined {
  const rawType = (attributeOf(target, 'type') ?? 'text').trim().toLowerCase()
  if (rawType === 'hidden' || rawType === 'password') return undefined
  return IMPLICIT_ROLE_BY_INPUT_TYPE[rawType] ?? 'textbox'
}

function implicitSelectRole(target: InteractionTarget): string {
  if (attributeOf(target, 'multiple') !== null) return 'listbox'
  const size = Number(attributeOf(target, 'size') ?? '0')
  return Number.isInteger(size) && size > 1 ? 'listbox' : 'combobox'
}

function implicitHtmlRole(target: InteractionTarget): string | undefined {
  const tag = tagNameOf(target)
  if (tag === 'a') return attributeOf(target, 'href') !== null ? 'link' : undefined
  if (tag === 'input') return implicitInputRole(target)
  if (tag === 'select') return implicitSelectRole(target)
  if (tag === 'section' && hasAccessibleNameHint(target)) return 'region'
  return IMPLICIT_ROLE_BY_TAG[tag]
}

function hasAccessibleNameHint(target: InteractionTarget): boolean {
  return (
    attributeOf(target, 'aria-label') !== null ||
    attributeOf(target, 'aria-labelledby') !== null ||
    attributeOf(target, 'title') !== null ||
    attributeOf(target, 'data-foggle-label') !== null
  )
}

export function resolveSemanticRole(
  owner: InteractionTarget,
  allowedRoles: ReadonlySet<string>,
): string | undefined {
  const rawRole = attributeOf(owner, 'role')
  const explicit = rawRole ? stripInvisibleCharacters(rawRole).trim().toLowerCase() : ''
  if (explicit.length > 0 && allowedRoles.has(explicit)) return explicit
  const implicit = implicitHtmlRole(owner)
  if (implicit !== undefined && allowedRoles.has(implicit)) return implicit
  return undefined
}

function collapseWhitespace(value: string): string {
  return stripInvisibleCharacters(value).replace(/\s+/g, ' ').trim()
}

export function sanitizeAccessibleLabel(
  rawLabel: string,
  maximumLabelBytes: number,
): AccessibleLabelResult {
  const collapsed = collapseWhitespace(rawLabel)
  if (collapsed.length === 0) return { redactedLabel: false }
  const scrubbed = scrubSensitiveText(collapsed)
  if (scrubbed.redacted) return { label: '[redacted]', redactedLabel: true }
  const clipped = clipUtf8Bytes(scrubbed.value, maximumLabelBytes)
  return clipped.length > 0 ? { label: clipped, redactedLabel: false } : { redactedLabel: false }
}

function firstNonEmpty(values: readonly (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && collapseWhitespace(value).length > 0)
}

function labelledByText(owner: InteractionTarget): string | undefined {
  const labelledBy = attributeOf(owner, 'aria-labelledby')
  if (!labelledBy) return undefined
  const documentNode = ownerDocumentOf(owner)
  if (documentNode === undefined) return undefined
  const pieces = labelledBy
    .split(/\s+/)
    .map((elementId) => elementId.trim())
    .filter((elementId) => elementId.length > 0)
    .flatMap((elementId) => referencedLabelText(documentNode, elementId))
  const combined = collapseWhitespace(pieces.join(' '))
  return combined.length > 0 ? combined : undefined
}

function referencedLabelText(documentNode: AccessibleDocument, elementId: string): readonly string[] {
  const referenced = documentNode.getElementById(elementId)
  if (referenced === null) return []
  if (isIgnoredNode(referenced) || isMaskedNode(referenced)) return []
  const nested = accessibleNameFromNode(referenced, { skipLabelledBy: true })
  return nested === undefined ? [] : [nested]
}

function wrappingLabelText(owner: InteractionTarget): string | undefined {
  const wrapping = owner.closest('label')
  if (wrapping === null || wrapping === owner) return undefined
  if (isIgnoredNode(wrapping) || isMaskedNode(wrapping)) return undefined
  return visibleTextOf(wrapping)
}

function listedLabelText(owner: InteractionTarget): string | undefined {
  const listed = asAccessibleControl(owner).labels
  if (!listed || listed.length === 0) return undefined
  const fromList = collapseWhitespace(
    Array.from(listed)
      .filter((label) => !isIgnoredNode(label) && !isMaskedNode(label))
      .map((label) => visibleTextOf(label))
      .join(' '),
  )
  return fromList.length > 0 ? fromList : undefined
}

function associatedLabelText(owner: InteractionTarget): string | undefined {
  return firstNonEmpty([listedLabelText(owner), wrappingLabelText(owner), labelledControlText(owner)])
}

function labelledControlText(owner: InteractionTarget): string | undefined {
  const controlId = attributeOf(owner, 'id') ?? asAccessibleControl(owner).id
  if (!controlId) return undefined
  const documentNode = ownerDocumentOf(owner)
  const labels = documentNode?.querySelectorAll?.('label')
  if (labels === undefined) return undefined
  const matched = Array.from(labels).filter((label) => attributeOf(label, 'for') === controlId)
  const text = collapseWhitespace(
    matched
      .filter((label) => !isIgnoredNode(label) && !isMaskedNode(label))
      .map((label) => visibleTextOf(label))
      .join(' '),
  )
  return text.length > 0 ? text : undefined
}

function childImageAlternative(owner: InteractionTarget): string | undefined {
  const children = asAccessibleControl(owner).childNodes
  if (children === undefined) return undefined
  const alternatives = Array.from(children).flatMap((child) => imageAlternativeFromChild(child))
  const combined = collapseWhitespace(alternatives.join(' '))
  return combined.length > 0 ? combined : undefined
}

function imageAlternativeFromChild(child: AccessibleChildNode): readonly string[] {
  const tag = child.tagName?.toLowerCase()
  if (tag === 'img') {
    const alternative = child.getAttribute?.('alt')
    return alternative ? [alternative] : []
  }
  if (tag === 'svg') {
    const titled = svgTitleText(child)
    return titled === undefined ? [] : [titled]
  }
  if (child.childNodes === undefined) return []
  return Array.from(child.childNodes).flatMap((nested) => imageAlternativeFromChild(nested))
}

function svgTitleText(svg: AccessibleChildNode): string | undefined {
  if (svg.childNodes === undefined) return undefined
  const titles = Array.from(svg.childNodes)
    .filter((child) => child.tagName?.toLowerCase() === 'title')
    .map((child) => child.textContent ?? '')
  const combined = collapseWhitespace(titles.join(' '))
  return combined.length > 0 ? combined : undefined
}

function visibleTextOf(node: InteractionTarget | AccessibleChildNode): string {
  return collapseWhitespace(collectVisibleText(node))
}

function collectVisibleText(node: InteractionTarget | AccessibleChildNode): string {
  const childNode = node as AccessibleChildNode
  if (childNode.nodeType === TEXT_NODE) return childNode.textContent ?? ''
  const tag = childNode.tagName?.toLowerCase()
  if (tag !== undefined && SKIPPED_TEXT_TAGS.has(tag)) return ''
  if (tag !== undefined && FORM_CONTROL_TAGS.has(tag)) return ''
  const asTarget = asInteractionTarget(node)
  if (asTarget !== undefined && (isIgnoredNode(asTarget) || isMaskedNode(asTarget))) return ''
  if (childNode.childNodes === undefined) return ''
  return Array.from(childNode.childNodes)
    .map((child) => collectVisibleText(child))
    .join(' ')
}

function asInteractionTarget(node: InteractionTarget | AccessibleChildNode): InteractionTarget | undefined {
  if (typeof (node as InteractionTarget).getAttribute !== 'function') return undefined
  if (typeof (node as InteractionTarget).closest !== 'function') return undefined
  if (typeof (node as InteractionTarget).tagName !== 'string') return undefined
  return node as InteractionTarget
}

function accessibleNameFromNode(
  owner: InteractionTarget,
  options: { readonly skipLabelledBy?: boolean } = {},
): string | undefined {
  const ariaLabel = attributeOf(owner, 'aria-label') ?? undefined
  const labelledBy = options.skipLabelledBy === true ? undefined : labelledByText(owner)
  const associated = FORM_CONTROL_TAGS.has(tagNameOf(owner)) ? associatedLabelText(owner) : wrappingLabelText(owner)
  const titleOrAlt =
    attributeOf(owner, 'title') ??
    attributeOf(owner, 'alt') ??
    childImageAlternative(owner) ??
    svgTitleText(asAccessibleControl(owner)) ??
    undefined
  const visible = visibleTextOf(owner)
  return firstNonEmpty([
    attributeOf(owner, 'data-foggle-label') ?? undefined,
    ariaLabel,
    labelledBy,
    associated,
    titleOrAlt,
    visible.length > 0 ? visible : undefined,
  ])
}

export function resolveAccessibleLabel(
  owner: InteractionTarget,
  maximumLabelBytes: number,
): AccessibleLabelResult {
  const rawLabel = accessibleNameFromNode(owner)
  if (rawLabel === undefined) return { redactedLabel: false }
  return sanitizeAccessibleLabel(rawLabel, maximumLabelBytes)
}

const LANDMARK_SELECTOR =
  'main, nav, header, footer, aside, form, [role="main"], [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="form"], [role="search"], [role="dialog"]'

function landmarkName(landmark: InteractionTarget): string {
  const labelled = attributeOf(landmark, 'aria-label') ?? attributeOf(landmark, 'data-foggle-label')
  if (labelled && labelled.trim().length > 0) return labelled
  const role = attributeOf(landmark, 'role')
  if (role && role.trim().length > 0) return role
  return tagNameOf(landmark)
}

export function resolveAccessPoint(target: InteractionTarget): string | undefined {
  const landmark = target.closest(LANDMARK_SELECTOR)
  if (landmark === null) return undefined
  const scrubbed = scrubSensitiveText(stripInvisibleCharacters(landmarkName(landmark)).trim())
  if (scrubbed.value.length === 0) return undefined
  return clipUtf8Bytes(scrubbed.value, 64)
}
