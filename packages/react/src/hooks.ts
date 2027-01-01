"use client";

import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

/**
 * True once the element has been at least 50% visible. Stays true, because an
 * impression is a fact that happened, not a current state.
 */
export function useInView(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const element = ref.current
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) setInView(true)
        }
      },
      { threshold: [0.5, 1] },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled, ref])

  return inView
}

/** Fires once the element has been in view for `dwellMs`. */
export function useDwell(
  active: boolean,
  dwellMs: number,
  onDwell: () => void,
): void {
  const callback = useRef(onDwell)
  callback.current = onDwell

  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => callback.current(), dwellMs)
    return () => clearTimeout(timer)
  }, [active, dwellMs])
}

/**
 * Live visibility for dwell capture. Unlike useInView, this goes false when
 * the element leaves the viewport.
 */
export function useLiveInView(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const element = ref.current
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        setInView(entry.isIntersecting && entry.intersectionRatio >= 0.5)
      },
      { threshold: [0.5, 1] },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled, ref])

  return inView
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/**
 * Accumulates visible dwell and flushes elapsed milliseconds when tracking
 * stops. When `enabled` is false, no listeners or timers are attached.
 */
function dwellClockMilliseconds(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

export function useContinuousDwell(
  enabled: boolean,
  active: boolean,
  onFlush: (elapsedMilliseconds: number) => void,
  consentGeneration = 0,
): () => number | undefined {
  const flushRef = useRef(onFlush)
  flushRef.current = onFlush
  const startedAt = useRef<number | undefined>(undefined)
  const accumulated = useRef(0)
  const generationRef = useRef(consentGeneration)
  const visibleDwellBeforeFlush = useRef(0)
  const hasStartedVisibleDwell = useRef(false)

  if (generationRef.current !== consentGeneration) {
    generationRef.current = consentGeneration
    startedAt.current = undefined
    accumulated.current = 0
    visibleDwellBeforeFlush.current = 0
    hasStartedVisibleDwell.current = false
  }

  useEffect(() => {
    if (!enabled) return
    const capturedConsentGeneration = consentGeneration

    const now = () =>
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()

    const pause = () => {
      if (startedAt.current === undefined) return
      const visibleMilliseconds = Math.max(0, now() - startedAt.current)
      accumulated.current += visibleMilliseconds
      visibleDwellBeforeFlush.current += visibleMilliseconds
      startedAt.current = undefined
    }

    const resume = () => {
      if (!active || pageHidden()) return
      if (startedAt.current !== undefined) return
      startedAt.current = now()
      hasStartedVisibleDwell.current = true
    }

    const flush = () => {
      pause()
      const elapsed = accumulated.current
      accumulated.current = 0
      if (generationRef.current !== capturedConsentGeneration) return
      if (elapsed > 0) flushRef.current(elapsed)
    }

    const onVisibility = () => {
      if (pageHidden()) {
        flush()
        return
      }
      resume()
    }

    if (active && !pageHidden()) resume()
    if (!active) flush()

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    return () => {
      flush()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }
  }, [enabled, active, consentGeneration])

  const dwellEnabled = useRef(enabled)
  dwellEnabled.current = enabled
  const readVisibleDwellMilliseconds = useRef((): number | undefined => {
    if (!dwellEnabled.current || !hasStartedVisibleDwell.current) return undefined
    const runningMilliseconds =
      startedAt.current === undefined ? 0 : Math.max(0, dwellClockMilliseconds() - startedAt.current)
    return visibleDwellBeforeFlush.current + runningMilliseconds
  })
  return readVisibleDwellMilliseconds.current
}
