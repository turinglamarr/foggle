import { css } from 'lit'

export const foggleCardTokens = css`:host {--foggle-card-bg: #ffffff;--foggle-card-fg: #1b1f1c;--foggle-card-muted: #5c675f;--foggle-card-border: #d7e0da;--foggle-card-accent: #2f6b4f;--foggle-card-accent-fg: #ffffff;--foggle-card-danger: #9b2c2c;--foggle-card-radius: 12px;--foggle-card-padding: 16px;--foggle-card-gap: 8px;--foggle-card-shadow: 0 1px 2px rgb(16 24 20 / 8%);--foggle-font: "Segoe UI", system-ui, sans-serif;--foggle-focus: 0 0 0 3px rgb(47 107 79 / 35%);color: var(--foggle-card-fg);font-family: var(--foggle-font);display: block}`

export const sharedControlStyles = css`button,input,select,textarea {font: inherit}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,[tabindex]:focus-visible {outline: none;box-shadow: var(--foggle-focus)}`
