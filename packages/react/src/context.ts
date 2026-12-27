"use client";

import { createContext, useContext } from 'react'
import type { ComponentType } from 'react'
import type { IdentifyInput } from '@foggle/core'
import type { FoggleConfig, Profile, VitalSnapshot } from '@foggle/web'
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
  /** Resolved auto-tracking option for slot content. */
  autoTrack: ResolvedAutoTrack
  recordImpression(id: string, position: number): void
  recordInteraction(
    id: string,
    type?: string,
    position?: number,
    meta?: Record<string, unknown>,
  ): void
  /** Records a named signal, including custom names such as `purchase`. */
  recordSignal(
    widgetId: string,
    signal: string,
    value?: number,
    meta?: Record<string, unknown>,
  ): void
  /** Records a captured native event that is not engagement (no stats change). */
  recordActivity(
    id: string,
    type: string,
    position?: number,
    meta?: Record<string, unknown>,
  ): void
  /** Records the outcome of resolving a widget's federated code. */
  recordLoad(id: string, info: LoadResultInfo): void
  /** Records a load failure with its message. */
  recordError(id: string, error: unknown): void
  /** Records one Core Web Vital mapped to a widget when possible. */
  recordVital(snapshot: VitalSnapshot): void
  loadWidget?: (id: string) => Promise<ComponentType<Record<string, unknown>>>
  identify(input: IdentifyInput): boolean
  reset(): void
}

export const FoggleContext = createContext<FoggleRuntime | null>(null)

export function useFoggleRuntime(): FoggleRuntime | null {
  return useContext(FoggleContext)
}
