// "Connect to your AI" workbench inside How it works. Without this file the
// page shows all six host setups stacked and hides the host rail. With it,
// one host is selected at a time, the rail indicator glides to it, and the
// setup pane crossfades to that host. This file only sets attributes; the
// stylesheet owns all sizing and motion. Copy buttons copy the URL or
// snippet beside them.

document.documentElement.classList.add('connect-host-picker-ready')

const DEFAULT_CONNECT_HOST = 'cursor'
const CONNECT_PICKER_HASH = '#connect-your-ai'
const COPIED_RESET_DELAY_MILLISECONDS = 1800
const MANUAL_COPY_FEEDBACK_MILLISECONDS = 6000
const APPLE_PLATFORM_PATTERN = /Mac|iPhone|iPad|iPod/

const copyFeedback = { resetTimer: undefined, activeButton: null }

function connectHostTabs() {
  return [...document.querySelectorAll('.connect-host-rail-tab[data-connect-host]')]
}

function connectHostPanels() {
  return [...document.querySelectorAll('.connect-host-panel[data-connect-host]')]
}

function selectedConnectHostTab() {
  return connectHostTabs().find((tab) => tab.getAttribute('aria-selected') === 'true') ?? null
}

function updateTab(tab, hostName) {
  const isSelected = tab.dataset.connectHost === hostName
  tab.setAttribute('aria-selected', String(isSelected))
  tab.setAttribute('tabindex', isSelected ? '0' : '-1')
}

// The panel being left keeps a marker until its fade-out ends, so it exits
// upward and then waits below, ready for its next entrance.
function isPanelLeaving(panel, isSelected) {
  if (isSelected) return false
  return panel.dataset.selected === 'true' || panel.dataset.leaving === 'true'
}

function updatePanel(panel, hostName) {
  const isSelected = panel.dataset.connectHost === hostName
  if (isPanelLeaving(panel, isSelected)) panel.setAttribute('data-leaving', 'true')
  else panel.removeAttribute('data-leaving')
  panel.setAttribute('data-selected', String(isSelected))
  panel.setAttribute('aria-hidden', String(!isSelected))
  panel.toggleAttribute('inert', !isSelected)
}

function finishPanelLeave(event) {
  const panel = event.target
  if (!(panel instanceof Element) || event.propertyName !== 'opacity') return
  panel.removeAttribute('data-leaving')
}

function selectConnectHost(hostName) {
  const tabs = connectHostTabs()
  const activeHostIndex = tabs.findIndex((tab) => tab.dataset.connectHost === hostName)
  const rail = document.querySelector('.connect-host-rail')
  if (rail === null || activeHostIndex === -1) return
  tabs.forEach((tab) => updateTab(tab, hostName))
  connectHostPanels().forEach((panel) => updatePanel(panel, hostName))
  rail.setAttribute('data-active-host-index', String(activeHostIndex))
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
  selectConnectHost(nextTab.dataset.connectHost)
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
  selectConnectHost(DEFAULT_CONNECT_HOST)
  rail.addEventListener('click', (event) => {
    const hostName = connectHostFromEvent(event)
    if (hostName === undefined) return
    selectConnectHost(hostName)
  })
  rail.addEventListener('keydown', handleTabKeydown)
  wireCopyButtons(picker)
  wirePickerArrivalFocus()
  picker.addEventListener('transitionend', finishPanelLeave)
}

document.addEventListener('DOMContentLoaded', startConnectHostPicker)
