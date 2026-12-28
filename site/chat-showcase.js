// "Try asking" chat showcase. Without this file the page shows all three
// sample questions and answers stacked, and hides the pills.
// With it, one pill is pressed at a time and its sample is the only one shown.

document.documentElement.classList.add('chat-showcase-ready')

const DEFAULT_SAMPLE = 'checkout'

function sampleButtons() {
  return [...document.querySelectorAll('.prompt-pill[data-sample]')]
}

function sampleExchanges() {
  return [...document.querySelectorAll('.chat-exchange[data-sample]')]
}

function showSample(sampleName) {
  sampleButtons().forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.sample === sampleName))
  })
  sampleExchanges().forEach((exchange) => {
    exchange.dataset.selected = String(exchange.dataset.sample === sampleName)
  })
}

function sampleFromEvent(event) {
  const button = event.target instanceof Element ? event.target.closest('.prompt-pill[data-sample]') : null
  return button === null ? undefined : button.dataset.sample
}

function startChatShowcase() {
  const pillGroup = document.querySelector('.prompt-pills')
  if (pillGroup === null) return
  showSample(DEFAULT_SAMPLE)
  pillGroup.addEventListener('click', (event) => {
    const sampleName = sampleFromEvent(event)
    if (sampleName === undefined) return
    showSample(sampleName)
  })
}

document.addEventListener('DOMContentLoaded', startChatShowcase)
