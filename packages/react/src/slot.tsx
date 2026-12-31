"use client";

import { Profiler, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { normalizeEventOwner, resolveOwner } from '@foggle/core'
import type { EventOwner } from '@foggle/core'
import { classifyDwellDurationBucket } from '@foggle/web'
import type { LoadMode, Profile, WidgetConfig } from '@foggle/web'
import { FoggleContext, FoggleOwnerContext, useFoggleOwner, useFoggleRuntime } from './context.js'
import { useFoggleIgnore } from './ignore.js'
import type { FoggleRuntime } from './context.js'
import { useContinuousDwell, useDwell, useInView, useLiveInView } from './hooks.js'

export interface FoggleSlotProps {
  /** Render one configured widget by id. */
  id?: string
  /** Render every widget assigned to a slot, in resolved order. */
  name?: string
  /** Optional owner tag for events emitted inside this slot; overrides inherited owner. */
  owner?: EventOwner
  /** Component registry for container slots. */
  components?: Record<string, ComponentType<Record<string, unknown>>>
  /** Inline component for a single slot. Works without any config entry. */
  component?: ComponentType<Record<string, unknown>>
  /** Props forwarded to the widget component. */
  props?: Record<string, unknown>
  children?: ReactNode
  /** Shown while loading, on error, or when no loader is configured. */
  fallback?: ReactNode
  when?: (profile: Profile) => boolean
  className?: string
  /** When false, marks this slot as an ignore zone so automatic capture skips it. */
  autoTrack?: boolean
}

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'

interface SlotItemProps extends FoggleSlotProps {
  runtime: FoggleRuntime
  id: string
}

const loadCache = new WeakMap<
  NonNullable<FoggleRuntime['loadWidget']>,
  Map<string, Promise<ComponentType<Record<string, unknown>>>>
>()

function loadOnce(
  loader: NonNullable<FoggleRuntime['loadWidget']>,
  id: string,
): Promise<ComponentType<Record<string, unknown>>> {
  const existingMap = loadCache.get(loader)
  const perLoader = existingMap ?? new Map<string, Promise<ComponentType<Record<string, unknown>>>>()
  if (!existingMap) loadCache.set(loader, perLoader)
  const existing = perLoader.get(id)
  if (existing) return existing
  const promise = loader(id).catch((error: unknown) => {
    perLoader.delete(id)
    throw error
  })
  perLoader.set(id, promise)
  return promise
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

const PROVIDED_COMPONENT = '\0provided'

function scopeRuntimeWithOwner(runtime: FoggleRuntime, slotOwner: EventOwner): FoggleRuntime {
  return {
    ...runtime,
    owner: slotOwner,
    recordImpression: (id, position, override) =>
      runtime.recordImpression(id, position, override ?? slotOwner),
    recordInteraction: (id, type, position, meta, override) =>
      runtime.recordInteraction(id, type, position, meta, override ?? slotOwner),
    recordSignal: (widgetId, signal, value, meta, override) =>
      runtime.recordSignal(widgetId, signal, value, meta, override ?? slotOwner),
    recordActivity: (id, type, position, meta, override) =>
      runtime.recordActivity(id, type, position, meta, override ?? slotOwner),
    recordLoad: (id, info, override) => runtime.recordLoad(id, info, override ?? slotOwner),
    recordError: (id, error, override) => runtime.recordError(id, error, override ?? slotOwner),
  }
}

function useWidgetComponent(
  runtime: FoggleRuntime,
  widget: WidgetConfig | undefined,
  triggered: boolean,
  provided: ComponentType<Record<string, unknown>> | undefined,
  resolvedOwner: EventOwner | undefined,
): {
  Component: ComponentType<Record<string, unknown>> | undefined
  status: LoadStatus
} {
  const [loaded, setLoaded] = useState<ComponentType<Record<string, unknown>> | undefined>(
    () => provided,
  )
  const [status, setStatus] = useState<LoadStatus>(() => (provided ? 'ready' : 'idle'))
  const loadWidget = runtime.loadWidget
  const runtimeRef = useRef(runtime)
  runtimeRef.current = runtime
  const ownerRef = useRef(resolvedOwner)
  ownerRef.current = resolvedOwner
  const loadedFor = useRef<string | undefined>(provided ? PROVIDED_COMPONENT : undefined)

  useEffect(() => {
    if (provided) {
      loadedFor.current = PROVIDED_COMPONENT
      setLoaded(() => provided)
      setStatus('ready')
      return
    }
    if (!widget || !widget.remote || !triggered) return
    if (loadedFor.current === widget.id) return
    if (!loadWidget) {
      setStatus('unavailable')
      return
    }

    const cancelled = { value: false }
    const start = nowMs()
    setStatus('loading')

    loadOnce(loadWidget, widget.id).then(
      (Component) => {
        if (cancelled.value) return
        loadedFor.current = widget.id
        setLoaded(() => Component)
        setStatus('ready')
        runtimeRef.current.recordLoad(
          widget.id,
          { status: 'ok', loadMs: Math.round(nowMs() - start) },
          ownerRef.current,
        )
      },
      (error: unknown) => {
        if (cancelled.value) return
        setStatus('error')
        const message = error instanceof Error ? error.message : String(error)
        runtimeRef.current.recordLoad(
          widget.id,
          { status: 'error', loadMs: Math.round(nowMs() - start), error: message },
          ownerRef.current,
        )
        runtimeRef.current.recordError(widget.id, error, ownerRef.current)
      },
    )

    return () => {
      cancelled.value = true
    }
  }, [provided, widget?.id, widget?.remote, triggered, loadWidget])

  return { Component: loaded, status }
}

function SlotItem(props: SlotItemProps): ReactNode {
  const {
    runtime,
    id,
    owner: ownerProp,
    component,
    props: componentProps,
    children,
    fallback,
    when,
    className,
  } = props

  const inheritedOwner = useFoggleOwner() ?? runtime.owner
  const explicitSlotOwner = normalizeEventOwner(ownerProp)
  const resolvedOwner = resolveOwner(inheritedOwner, explicitSlotOwner)

  const scopedRuntime = useMemo(
    () => (explicitSlotOwner ? scopeRuntimeWithOwner(runtime, explicitSlotOwner) : runtime),
    [runtime, explicitSlotOwner],
  )

  const widget = runtime.config.widgets.find((w) => w.id === id)
  const slot = widget?.slot
  const ids = slot ? runtime.profile.order[slot] ?? [] : []
  const position = ids.indexOf(id)
  const allowed = position >= 0 && (!when || when(runtime.profile))
  const loadMode: LoadMode = runtime.profile.load[id] ?? widget?.loadMode ?? 'visible'

  const provided = useMemo<ComponentType<Record<string, unknown>> | undefined>(() => {
    if (component) return component
    if (children === undefined) return undefined
    return function FoggleSlotChildren() {
      return <>{children}</>
    }
  }, [component, children])

  const ref = useRef<HTMLDivElement>(null)
  const ignoredByContext = useFoggleIgnore()
  const [ignoredByAncestor, setIgnoredByAncestor] = useState(false)
  useLayoutEffect(() => {
    setIgnoredByAncestor(ref.current?.closest('[data-foggle-ignore]') != null)
  }, [props.autoTrack, ignoredByContext])
  const suppressAutomaticSlotCapture = ignoredByContext || ignoredByAncestor || props.autoTrack === false
  const [intent, setIntent] = useState(false)
  const [idle, setIdle] = useState(false)
  const inView = useInView(ref, allowed)
  const liveInView = useLiveInView(ref, allowed && runtime.autoTrack.dwell)
  const runtimeRef = useRef(scopedRuntime)
  runtimeRef.current = scopedRuntime

  useEffect(() => {
    if (loadMode !== 'idle' || typeof window === 'undefined') return
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback
    if (typeof ric === 'function') {
      const handle = ric(() => setIdle(true))
      return () => {
        ;(window as Window & { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(
          handle,
        )
      }
    }
    const timer = setTimeout(() => setIdle(true), 1)
    return () => clearTimeout(timer)
  }, [loadMode])

  const triggered =
    loadMode === 'eager' ||
    (loadMode === 'visible' && inView) ||
    (loadMode === 'intent' && intent) ||
    (loadMode === 'idle' && idle)

  const { Component, status } = useWidgetComponent(
    scopedRuntime,
    widget,
    triggered,
    provided,
    resolvedOwner,
  )

  useDwell(allowed && inView && status === 'ready' && !suppressAutomaticSlotCapture, 1000, () => {
    runtimeRef.current.recordImpression(id, position, resolvedOwner)
  })

  const dwellActive = allowed && liveInView && status === 'ready' && !suppressAutomaticSlotCapture
  const readVisibleDwellMilliseconds = useContinuousDwell(
    runtime.autoTrack.dwell,
    dwellActive,
    (elapsedMilliseconds) => {
      runtimeRef.current.recordSignal(
        id,
        'dwell',
        elapsedMilliseconds,
        { dwell_duration_bucket: classifyDwellDurationBucket(elapsedMilliseconds) },
        resolvedOwner,
      )
    },
    runtime.consentGeneration ?? 0,
  )

  const widgetTiming = runtime.widgetTiming
  useEffect(() => {
    if (!widgetTiming) return
    return widgetTiming.registerDwellReader(id, readVisibleDwellMilliseconds)
  }, [widgetTiming, id, readVisibleDwellMilliseconds])

  if (!allowed) return null

  const body =
    status === 'ready' && Component ? <Component {...(componentProps ?? {})} /> : (fallback ?? null)

  const inner = (
    <FoggleOwnerContext.Provider value={resolvedOwner}>
      {explicitSlotOwner ? (
        <FoggleContext.Provider value={scopedRuntime}>{body}</FoggleContext.Provider>
      ) : (
        body
      )}
    </FoggleOwnerContext.Provider>
  )

  const renderedWidget =
    widgetTiming && status === 'ready' && Component ? (
      <Profiler
        id={id}
        onRender={(profiledWidgetId, _phase, actualDurationMilliseconds) =>
          widgetTiming.recordRenderMilliseconds(profiledWidgetId, actualDurationMilliseconds)
        }
      >
        {inner}
      </Profiler>
    ) : (
      inner
    )

  return (
    <div
      ref={ref}
      className={className}
      data-foggle-slot={slot}
      data-foggle-widget={id}
      data-foggle-position={position}
      data-foggle-load={loadMode}
      data-foggle-status={status}
      {...(props.autoTrack === false ? { 'data-foggle-ignore': '' } : {})}
      {...(explicitSlotOwner ? { 'data-foggle-owner': explicitSlotOwner } : {})}
      onPointerEnter={() => setIntent(true)}
      onFocusCapture={() => setIntent(true)}
    >
      {renderedWidget}
    </div>
  )
}

function PlainSlot(props: FoggleSlotProps): ReactNode {
  const { component: Component, props: componentProps, children, owner } = props
  const inheritedOwner = useFoggleOwner()
  const resolvedOwner = resolveOwner(inheritedOwner, owner)
  const content = Component ? <Component {...(componentProps ?? {})} /> : <>{children ?? null}</>
  if (resolvedOwner === undefined) return content
  return <FoggleOwnerContext.Provider value={resolvedOwner}>{content}</FoggleOwnerContext.Provider>
}

function SlotGroup(
  props: FoggleSlotProps & { runtime: FoggleRuntime | null; name: string },
): ReactNode {
  const { runtime, name, components = {}, owner, ...rest } = props
  const inheritedOwner = useFoggleOwner() ?? runtime?.owner
  const resolvedOwner = resolveOwner(inheritedOwner, owner)

  if (!runtime) {
    const plain = (
      <>
        {Object.entries(components).map(([id, Component]) => (
          <Component key={id} {...(rest.props ?? {})} />
        ))}
      </>
    )
    return resolvedOwner === undefined ? (
      plain
    ) : (
      <FoggleOwnerContext.Provider value={resolvedOwner}>{plain}</FoggleOwnerContext.Provider>
    )
  }

  const ids = runtime.profile.order[name] ?? []
  return (
    <FoggleOwnerContext.Provider value={resolvedOwner}>
      {ids.map((id) => {
        const Component = components[id]
        const remote = runtime.config.widgets.some((w) => w.id === id && w.remote)
        if (!Component && !remote) return null
        return (
          <SlotItem
            key={id}
            {...rest}
            owner={owner}
            runtime={runtime}
            id={id}
            component={Component}
          />
        )
      })}
    </FoggleOwnerContext.Provider>
  )
}

export function FoggleSlot(props: FoggleSlotProps): ReactNode {
  const runtime = useFoggleRuntime()

  if (props.name) {
    return <SlotGroup {...props} name={props.name} runtime={runtime} />
  }
  if (!props.id) {
    throw new Error('foggle: <FoggleSlot> requires an id or a name')
  }
  if (!runtime) {
    return <PlainSlot {...props} />
  }
  return <SlotItem {...props} id={props.id} runtime={runtime} />
}
