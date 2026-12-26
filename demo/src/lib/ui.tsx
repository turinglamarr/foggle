import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon } from './icons'
import type { IconName } from './icons'

type ButtonVariant = 'primary' | 'secondary' | 'quiet'

export function Button({
  variant = 'secondary',
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  icon?: IconName
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`ui-button ui-button-${variant}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </button>
  )
}

export type PillTone = 'neutral' | 'positive' | 'warning' | 'accent' | 'danger' | 'violet'

export function Pill({
  children,
  tone = 'neutral',
  icon,
  dot = false,
}: {
  children: ReactNode
  tone?: PillTone
  icon?: IconName
  dot?: boolean
}) {
  return (
    <span className={`ui-pill ui-pill-${tone}`}>
      {dot && <i className="ui-pill-dot" aria-hidden="true" />}
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  )
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.min(100, Math.max(0, Math.round(value * 100)))
  return (
    <div
      className="ui-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <span className={`ui-w-${pct}`} />
    </div>
  )
}
