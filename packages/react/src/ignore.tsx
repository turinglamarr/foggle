"use client";

import type { ReactNode } from 'react'

export interface FoggleIgnoreProps {
  readonly children?: ReactNode
  readonly className?: string
}

/**
 * Privacy zone wrapper: suppresses all automatic Foggle capture (interactions,
 * dwell, and impressions) for its entire DOM subtree via data-foggle-ignore.
 */
export function FoggleIgnore(props: FoggleIgnoreProps): ReactNode {
  const { children, className } = props
  return (
    <div data-foggle-ignore="true" className={className}>
      {children}
    </div>
  )
}
