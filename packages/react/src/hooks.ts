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
export function useContinuousDwell(
  enabled: boolean,
  active: boolean,
  onFlush: (elapsedMs: number) => void,
  consentGeneration = 0,
): void {
  const flushRef = useRef(onFlush)
  flushRef.current = onFlush
  const startedAt = useRef<number | undefined>(undefined)
  const accumulated = useRef(0)
  const generationRef = useRef(consentGeneration)

  useEffect(() => {
    if (generationRef.current !== consentGeneration) {
      generationRef.current = consentGeneration
      startedAt.current = undefined
      accumulated.current = 0
    }
  }, [consentGeneration])

  useEffect(() => {
    if (!enabled) return
    const capturedGeneration = consentGeneration

    const now = () =>
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()

    const pause = () => {
      if (startedAt.current === undefined) return
      accumulated.current += Math.max(0, now() - startedAt.current)
      startedAt.current = undefined
    }

    const resume = () => {
      if (!active || pageHidden()) return
      if (startedAt.current !== undefined) return
      startedAt.current = now()
    }

    const flush = () => {
      pause()
      const elapsed = accumulated.current
      accumulated.current = 0
      if (generationRef.current !== capturedGeneration) return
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
}
