"use client";

import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

export interface FoggleIgnoreProps {
  readonly children?: ReactNode
  readonly className?: string
}

export const FoggleIgnoreContext = createContext(false)

export function useFoggleIgnore(): boolean {
  return useContext(FoggleIgnoreContext)
}

/**
 * Privacy zone wrapper: suppresses all automatic Foggle capture (interactions,
 * dwell, and impressions) for its entire DOM subtree via data-foggle-ignore.
 */
export function FoggleIgnore(props: FoggleIgnoreProps): ReactNode {
  const { children, className } = props
  return (
    <FoggleIgnoreContext.Provider value={true}>
      <span style={{ display: 'contents' }} data-foggle-ignore="" className={className}>
        {children}
      </span>
    </FoggleIgnoreContext.Provider>
  )
}
