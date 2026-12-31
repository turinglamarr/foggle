"use client";

import { createContext, useContext } from 'react'
import type { ComponentType } from 'react'
import type { EventOwner, IdentifyInput } from '@foggle/core'
import type { FoggleConfig, Profile, VitalSnapshot, WidgetTimingRegistry } from '@foggle/web'
import type { ResolvedAutoTrack } from './autoTrack.js'

export interface LoadResultInfo {
  status: 'ok' | 'error' | 'timeout'
  loadMs?: number
  error?: string
}

export interface FoggleRuntime {
  config: FoggleConfig
  profile: Profile
  route: string
  session: string
  /** Resolved owner tag inherited from FoggleProvider or enclosing FoggleSlot. */
  owner?: EventOwner
  /** Monotonic counter incremented on consent revocation or identity reset (F08). */
  consentGeneration?: number
  /** Resolved auto-tracking option for slot content. */
  autoTrack: ResolvedAutoTrack
  /** Known load, render, and dwell timing per widget, stamped onto interactions when available. */
  widgetTiming?: WidgetTimingRegistry
  recordImpression(id: string, position: number, ownerOverride?: EventOwner): void
  recordInteraction(
    id: string,
    type?: string,
    position?: number,
    meta?: Record<string, unknown>,
    ownerOverride?: EventOwner,
  ): void
  /** Records a named signal, including custom names such as `purchase`. */
  recordSignal(
    widgetId: string,
    signal: string,
    value?: number,
    meta?: Record<string, unknown>,
    ownerOverride?: EventOwner,
  ): void
  /** Records a captured native event that is not engagement (no stats change). */
  recordActivity(
    id: string,
    type: string,
    position?: number,
    meta?: Record<string, unknown>,
    ownerOverride?: EventOwner,
  ): void
  /** Records the outcome of resolving a widget's federated code. */
  recordLoad(id: string, info: LoadResultInfo, ownerOverride?: EventOwner): void
  /** Records a load failure with its message. */
  recordError(id: string, error: unknown, ownerOverride?: EventOwner): void
  /** Records one Core Web Vital mapped to a widget when possible. */
  recordVital(snapshot: VitalSnapshot): void
  loadWidget?: (id: string) => Promise<ComponentType<Record<string, unknown>>>
  identify(input: IdentifyInput): boolean
  reset(): void
}

export const FoggleContext = createContext<FoggleRuntime | null>(null)
export const FoggleOwnerContext = createContext<EventOwner | undefined>(undefined)

export function useFoggleRuntime(): FoggleRuntime | null {
  return useContext(FoggleContext)
}

export function useFoggleOwner(): EventOwner | undefined {
  return useContext(FoggleOwnerContext)
}
