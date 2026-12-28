// "Connect to your AI" workbench inside How it works. Without this file the
// page shows all six host setups stacked and hides the host rail. With it,
// one host is selected at a time, the rail indicator glides to it, and the
// setup pane crossfades and resizes to that host. Copy buttons copy the URL
// or snippet beside them.

document.documentElement.classList.add('connect-host-picker-ready')

const DEFAULT_CONNECT_HOST = 'cursor'
const CONNECT_PICKER_HASH = '#connect-your-ai'
const PANEL_CROSSFADE_MILLISECONDS = 180
const COPIED_RESET_DELAY_MILLISECONDS = 1800
const MANUAL_COPY_FEEDBACK_MILLISECONDS = 6000
const APPLE_PLATFORM_PATTERN = /Mac|iPhone|iPad|iPod/

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
const copyFeedback = { resetTimer: undefined, activeButton: null }
const panelLeaveTimers = new Map()

function connectHostTabs() {
  return [...document.querySelectorAll('.connect-host-rail-tab[data-connect-host]')]
}

function connectHostPanels() {
  return [...document.querySelectorAll('.connect-host-panel[data-connect-host]')]
}

function selectedConnectHostTab() {
  return connectHostTabs().find((tab) => tab.getAttribute('aria-selected') === 'true') ?? null
}

function selectedConnectHost() {
  return selectedConnectHostTab()?.dataset.connectHost ?? DEFAULT_CONNECT_HOST
}

function moveRailIndicator(rail) {
  const indicator = rail.querySelector('.connect-host-rail-active-indicator')
  const selectedTab = selectedConnectHostTab()
  if (indicator === null || selectedTab === null) return
  indicator.style.width = selectedTab.offsetWidth + 'px'
  indicator.style.height = selectedTab.offsetHeight + 'px'
  indicator.style.transform = 'translate3d(' + selectedTab.offsetLeft + 'px, ' + selectedTab.offsetTop + 'px, 0)'
  rail.dataset.indicatorReady = 'true'
}

function verticalPadding(element) {
  const computed = window.getComputedStyle(element)
  return parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom)
}

function visibleConnectHostPanel() {
  return connectHostPanels().find((panel) => panel.dataset.connectHost === selectedConnectHost()) ?? null
}

function fitPanelsToSelectedPanel(panels, animateHeight) {
  const panel = visibleConnectHostPanel()
  if (panel === null) return
  const targetHeight = panel.offsetHeight + verticalPadding(panels) + 'px'
  if (animateHeight && !reducedMotionQuery.matches) {
    panels.style.height = targetHeight
    return
  }
  const previousTransition = panels.style.transition
  panels.style.transition = 'none'
  panels.style.height = targetHeight
  void panels.offsetHeight
  panels.style.transition = previousTransition
}

function clearPanelMotion(panel) {
  window.clearTimeout(panelLeaveTimers.get(panel))
  panelLeaveTimers.delete(panel)
  panel.removeAttribute('data-leaving')
  panel.removeAttribute('data-entering')
}

function startPanelLeave(panel) {
  panel.dataset.leaving = 'true'
  panel.dataset.selected = 'true'
  const timer = window.setTimeout(() => {
    panel.removeAttribute('data-leaving')
    panelLeaveTimers.delete(panel)
    if (panel.dataset.connectHost !== selectedConnectHost()) panel.dataset.selected = 'false'
  }, PANEL_CROSSFADE_MILLISECONDS)
  panelLeaveTimers.set(panel, timer)
}

function updatePanel(panel, hostName, animate) {
  const isSelected = panel.dataset.connectHost === hostName
  const wasVisible = panel.dataset.selected === 'true' && panel.dataset.leaving !== 'true'
  const shouldAnimate = animate && !reducedMotionQuery.matches
  clearPanelMotion(panel)
  panel.dataset.selected = String(isSelected || (!isSelected && wasVisible && shouldAnimate))
  if (!isSelected && wasVisible && shouldAnimate) startPanelLeave(panel)
  if (!isSelected || !shouldAnimate) return
  void panel.offsetWidth
  panel.dataset.entering = 'true'
}

function selectConnectHost(hostName, animate) {
  connectHostTabs().forEach((tab) => {
    const isSelected = tab.dataset.connectHost === hostName
    tab.setAttribute('aria-selected', String(isSelected))
    tab.setAttribute('tabindex', isSelected ? '0' : '-1')
  })
  connectHostPanels().forEach((panel) => updatePanel(panel, hostName, animate))
  const rail = document.querySelector('.connect-host-rail')
  const panels = document.querySelector('.connect-host-panels')
  if (rail !== null) moveRailIndicator(rail)
  if (panels !== null) fitPanelsToSelectedPanel(panels, animate)
}

function refitWorkbench() {
  const rail = document.querySelector('.connect-host-rail')
  const panels = document.querySelector('.connect-host-panels')
  if (rail !== null) moveRailIndicator(rail)
  if (panels !== null) fitPanelsToSelectedPanel(panels, false)
}

function wireTabRoles(rail) {
  rail.setAttribute('role', 'tablist')
  connectHostTabs().forEach((tab) => {
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', 'connect-host-panel-' + tab.dataset.connectHost)
  })
  connectHostPanels().forEach((panel) => {
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', 'connect-host-tab-' + panel.dataset.connectHost)
  })
}

function connectHostFromEvent(event) {
  const tab = event.target instanceof Element ? event.target.closest('.connect-host-rail-tab[data-connect-host]') : null
  return tab === null ? undefined : tab.dataset.connectHost
}

const TAB_KEY_MOVES = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (index, count) => count - 1,
}

function handleTabKeydown(event) {
  const moveFocus = TAB_KEY_MOVES[event.key]
  if (moveFocus === undefined) return
  const tabs = connectHostTabs()
  const currentIndex = tabs.indexOf(event.target)
  if (currentIndex === -1) return
  event.preventDefault()
  const nextTab = tabs[moveFocus(currentIndex, tabs.length)]
  selectConnectHost(nextTab.dataset.connectHost, true)
  nextTab.focus()
}

function focusSelectedConnectHostTab() {
  const tab = selectedConnectHostTab()
  if (tab === null) return
  tab.focus({ preventScroll: true })
}

function isConnectPickerLink(event) {
  const link = event.target instanceof Element ? event.target.closest('a[href="' + CONNECT_PICKER_HASH + '"]') : null
  return link !== null
}

function focusPickerAfterLoad() {
  if (document.readyState === 'complete') {
    focusSelectedConnectHostTab()
    return
  }
  window.addEventListener('load', focusSelectedConnectHostTab, { once: true })
}

function wirePickerArrivalFocus() {
  document.addEventListener('click', (event) => {
    if (!isConnectPickerLink(event)) return
    focusSelectedConnectHostTab()
  })
  window.addEventListener('hashchange', () => {
    if (window.location.hash !== CONNECT_PICKER_HASH) return
    focusSelectedConnectHostTab()
  })
  if (window.location.hash === CONNECT_PICKER_HASH) focusPickerAfterLoad()
}

function announceCopyStatus(message) {
  const status = document.getElementById('connect-copy-status')
  if (status === null) return
  status.textContent = message
}

function setCopyButtonLabel(button, text) {
  const label = button.querySelector('.connect-copy-button-label')
  if (label === null) return
  label.textContent = text
}

function restoreCopyButton(button) {
  button.dataset.copyState = 'default'
  setCopyButtonLabel(button, button.dataset.copyLabel)
  const surface = button.closest('[data-copy-surface]')
  if (surface !== null) surface.removeAttribute('data-copied')
}

function clearCopyFeedback() {
  window.clearTimeout(copyFeedback.resetTimer)
  if (copyFeedback.activeButton !== null) restoreCopyButton(copyFeedback.activeButton)
  copyFeedback.activeButton = null
  announceCopyStatus('')
}

function showCopyFeedback(button, state, labelText, statusText, durationMilliseconds) {
  clearCopyFeedback()
  button.dataset.copyState = state
  setCopyButtonLabel(button, labelText)
  const surface = button.closest('[data-copy-surface]')
  if (surface !== null && state === 'copied') surface.dataset.copied = 'true'
  announceCopyStatus(statusText)
  copyFeedback.activeButton = button
  copyFeedback.resetTimer = window.setTimeout(() => {
    restoreCopyButton(button)
    copyFeedback.activeButton = null
    announceCopyStatus('')
  }, durationMilliseconds)
}

function copiedStatusText(button) {
  const kind = button.dataset.copyLabel.replace(/^Copy\s*/, '')
  return kind === '' ? 'Copied command' : 'Copied ' + kind
}

function manualCopyPrompt() {
  return APPLE_PLATFORM_PATTERN.test(navigator.userAgent) ? 'Press ⌘C to copy' : 'Press Ctrl+C to copy'
}

function selectSnippetText(snippet) {
  const selection = window.getSelection()
  if (selection === null) return
  const range = document.createRange()
  range.selectNodeContents(snippet)
  selection.removeAllRanges()
  selection.addRange(range)
}

function showManualCopyFallback(button, snippet) {
  selectSnippetText(snippet)
  const prompt = manualCopyPrompt()
  showCopyFeedback(button, 'manual-copy', prompt, prompt, MANUAL_COPY_FEEDBACK_MILLISECONDS)
}

async function copySnippet(button) {
  const snippet = document.getElementById(button.dataset.copyTarget)
  if (snippet === null) return
  const snippetText = snippet.textContent
  if (navigator.clipboard === undefined || typeof navigator.clipboard.writeText !== 'function') {
    showManualCopyFallback(button, snippet)
    return
  }
  try {
    await navigator.clipboard.writeText(snippetText)
    showCopyFeedback(button, 'copied', button.dataset.copyDoneLabel ?? 'Copied', copiedStatusText(button), COPIED_RESET_DELAY_MILLISECONDS)
  } catch {
    showManualCopyFallback(button, snippet)
  }
}

function wireCopyButtons(picker) {
  picker.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('.connect-copy-button[data-copy-target]') : null
    if (button === null) return
    copySnippet(button)
  })
}

function startConnectHostPicker() {
  const picker = document.getElementById('connect-your-ai')
  if (picker === null) return
  const rail = picker.querySelector('.connect-host-rail')
  if (rail === null) return
  wireTabRoles(rail)
  selectConnectHost(DEFAULT_CONNECT_HOST, false)
  rail.addEventListener('click', (event) => {
    const hostName = connectHostFromEvent(event)
    if (hostName === undefined) return
    selectConnectHost(hostName, true)
  })
  rail.addEventListener('keydown', handleTabKeydown)
  wireCopyButtons(picker)
  wirePickerArrivalFocus()
  window.addEventListener('resize', refitWorkbench)
  if (document.fonts !== undefined) document.fonts.ready.then(refitWorkbench)
}

document.addEventListener('DOMContentLoaded', startConnectHostPicker)
