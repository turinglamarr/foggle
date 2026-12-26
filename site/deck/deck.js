const slides = [...document.querySelectorAll('.slide')]
const dotsBox = document.querySelector('.dots')
const count = document.querySelector('.count')
const notesPanel = document.querySelector('div.notes')
const prevBtn = document.querySelector('.nav-prev')
const nextBtn = document.querySelector('.nav-next')

function clampIndex(n) {
  return Math.max(0, Math.min(slides.length - 1, n))
}

function indexFromHash() {
  const hash = Number(location.hash.slice(1))
  if (Number.isFinite(hash) && hash > 0) return clampIndex(hash - 1)
  return 0
}

function currentIndex() {
  return indexFromHash()
}

function markDot(dot, isActive) {
  dot.classList.toggle('on', isActive)
  if (isActive) {
    dot.setAttribute('aria-current', 'true')
    return
  }
  dot.removeAttribute('aria-current')
}

function showNotes(index) {
  notesPanel.textContent = ''
  const note = slides[index].querySelector('.notes')
  if (note) notesPanel.innerHTML = note.innerHTML
}

function show(n) {
  const index = clampIndex(n)
  slides.forEach((slide, k) => slide.classList.toggle('active', k === index))
  dots.forEach((dot, k) => markDot(dot, k === index))
  count.textContent = `${index + 1} / ${slides.length}`
  showNotes(index)
  slides[index].scrollTop = 0
  prevBtn.disabled = index === 0
  nextBtn.disabled = index === slides.length - 1
  history.replaceState(null, '', '#' + (index + 1))
}

function toggleNotes() {
  document.body.classList.toggle('notes-on')
}

function allowClickAdvance() {
  const coarse = window.matchMedia('(pointer: coarse)').matches
  return window.innerWidth > 679 && coarse === false
}

function isInteractiveTarget(target) {
  return target.closest('a, button') !== null
}

function shouldIgnoreAdvanceClick(target) {
  return target.closest('a, button, .dots, .notes, .deck-bar, .table-wrap') !== null
}

slides.forEach((slide, k) => {
  const dot = document.createElement('button')
  dot.type = 'button'
  dot.setAttribute('aria-label', `Go to slide ${k + 1}: ${slide.dataset.title}`)
  dot.addEventListener('click', () => {
    show(k)
    dot.blur()
  })
  dotsBox.appendChild(dot)
})
const dots = [...dotsBox.children]

prevBtn.addEventListener('click', (event) => {
  event.stopPropagation()
  show(currentIndex() - 1)
  prevBtn.blur()
})
nextBtn.addEventListener('click', (event) => {
  event.stopPropagation()
  show(currentIndex() + 1)
  nextBtn.blur()
})

const KEY_HANDLERS = {
  ArrowRight: () => show(currentIndex() + 1),
  PageDown: () => show(currentIndex() + 1),
  ' ': () => show(currentIndex() + 1),
  ArrowLeft: () => show(currentIndex() - 1),
  PageUp: () => show(currentIndex() - 1),
  Home: () => show(0),
  End: () => show(slides.length - 1),
  n: toggleNotes,
  N: toggleNotes,
  Escape: () => document.body.classList.remove('notes-on'),
}

addEventListener('keydown', (event) => {
  if (isInteractiveTarget(event.target) && (event.key === ' ' || event.key === 'Enter')) return
  const handler = KEY_HANDLERS[event.key]
  if (handler) handler()
})

addEventListener('click', (event) => {
  if (allowClickAdvance() === false) return
  if (shouldIgnoreAdvanceClick(event.target)) return
  show(currentIndex() + 1)
})

const touchSession = {
  x: null,
  y: null,
  ignore: false,
}

function resetTouchSession() {
  touchSession.x = null
  touchSession.y = null
  touchSession.ignore = false
}

addEventListener('touchstart', (event) => {
  const touch = event.touches[0]
  touchSession.x = touch.clientX
  touchSession.y = touch.clientY
  touchSession.ignore = event.target.closest('.table-wrap') !== null
}, { passive: true })

addEventListener('touchend', (event) => {
  if (touchSession.x === null || touchSession.y === null) return
  const dx = event.changedTouches[0].clientX - touchSession.x
  const dy = event.changedTouches[0].clientY - touchSession.y
  const shouldSwipe = touchSession.ignore === false && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4
  resetTouchSession()
  if (shouldSwipe) show(currentIndex() + (dx < 0 ? 1 : -1))
}, { passive: true })

show(indexFromHash())
addEventListener('hashchange', () => show(indexFromHash()))
window.deck = {
  next: () => show(currentIndex() + 1),
  prev: () => show(currentIndex() - 1),
  show,
  toggleNotes,
}
