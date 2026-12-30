import type { ReactNode } from 'react'

const ICON_PATHS = {
  layers: (
    <>
      <path d="m10 2.8 7.2 3.8L10 10.4 2.8 6.6z" />
      <path d="m2.8 10.2 7.2 3.8 7.2-3.8M2.8 13.6 10 17.4l7.2-3.8" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4.5" width="14" height="12" rx="2" />
      <path d="M3 8.5h14M7 3v3M13 3v3" />
    </>
  ),
  bars: <path d="M4 16V9M8 16V5M12 16v-4M16 16V7" />,
  refresh: (
    <>
      <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6" />
      <path d="M16.8 3.4v3.4h-3.4" />
    </>
  ),
  shield: (
    <>
      <path d="M10 2.6 16.2 4.8v4.5c0 3.7-2.5 6.4-6.2 8.1-3.7-1.7-6.2-4.4-6.2-8.1V4.8z" />
      <path d="m7.2 9.9 2 1.9 3.6-3.9" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="9" width="12" height="8" rx="2" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 10S5.5 4.8 10 4.8 17.5 10 17.5 10 14.5 15.2 10 15.2 2.5 10 2.5 10z" />
      <circle cx="10" cy="10" r="2.2" />
    </>
  ),
  cursor: <path d="M5 3.5 15.5 9l-4.6 1.6L9 15.4z" />,
  chevron: <path d="M7.5 5 12.5 10l-5 5" />,
  pulse: <path d="M2.4 10.6h3.4L8 5.2l3.4 9.6 2-4.2h4.2" />,
} satisfies Record<string, ReactNode>

export type GlobalIconName = keyof typeof ICON_PATHS

export function GlobalIcon({ name, size = 14 }: { readonly name: GlobalIconName; readonly size?: number }) {
  return (
    <svg
      className="studio-icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}
