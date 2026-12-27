import type { FoggleConfig } from '@foggle/web'

/** Bump together with dashboard/build.mjs when widget code changes. */
export const DEMO_BUILD_ID = 'northstar-2026.12'
/** On-device personalization key only. Studio never sends this as event `user`. */
export const STUDIO_LOCAL_USER_ID = 'studio-local'

export const BASE_CONFIG: FoggleConfig = {
  version: 1,
  widgets: [
    {
      id: 'wallet.balance',
      label: 'Wallet balance',
      description: 'Balance, transfer and add-money actions',
      slot: 'home.feed',
      order: 0,
      bytes: 62_000,
      loadMode: 'eager',
      criticality: 'high',
    },
    { id: 'insights.chart', label: 'Spending insights', description: 'Monthly spending chart', slot: 'home.feed', order: 1, bytes: 38_000, loadMode: 'visible' },
    { id: 'rewards.banner', label: 'Rewards', description: 'Points balance and redemption', slot: 'home.feed', order: 2, bytes: 22_000, loadMode: 'visible' },
    { id: 'promo.carousel', label: 'Just for you', description: 'Rotating offers carousel', slot: 'home.feed', order: 3, bytes: 28_000, loadMode: 'visible' },
    { id: 'tip.survey', label: 'Weekly check-in', description: 'One-question spending survey', slot: 'home.feed', order: 4, bytes: 14_000, loadMode: 'idle' },
    { id: 'quick.tip', label: 'Quick tip', description: 'Rotating money tips', slot: 'home.feed', order: 5, bytes: 9_000, loadMode: 'idle' },
    {
      id: 'help.link',
      label: 'Support',
      description: 'Help centre topics and chat',
      slot: 'home.feed',
      order: 6,
      bytes: 7_000,
      loadMode: 'eager',
      remote: 'support',
    },
  ],
  ranking: {
    explorationRate: 0.15,
    // Ranking ignores minImpressions: a widget ranks once it gets a click or
    // Enter, and view impressions never change the order.
    maxMovePerWeek: 3,
    halfLifeDays: 14,
    cadence: { mode: 'live' },
  },
  guards: {
    aboveFoldMaxBytes: 84_000,
    maxConcurrentRemotes: 2,
  },
  rollout: { enabled: true, holdout: 0.15, seed: 'northstar' },
  privacy: { redact: ['url.query'] },
}

export const WIDGET_LABELS: Record<string, string> = Object.fromEntries(
  BASE_CONFIG.widgets.map((widget) => [widget.id, widget.label ?? widget.id]),
)

export const DECLARED_ORDER = [...BASE_CONFIG.widgets]
  .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  .map((widget) => widget.id)
