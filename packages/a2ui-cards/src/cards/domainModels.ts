export const GOLF_METRIC_MODEL = {
  preset: 'neutral',
  windowLabel: 'Last 7 days, all courses',
  headline: 'Putting greens drop-off',
  kpis: [
    { value: '28%', label: 'rounds reaching a putt' },
    { value: '2,140', label: 'rounds logged' },
    { value: '386', label: 'golfers' },
  ],
  heroVisual: {
    kind: 'score_ring',
    title: 'Green reach rate',
    scoreLabel: '28%',
    subtitle: 'Share of rounds that reached a putt on the green.',
  },
} as const

export const GOLF_BREAKDOWN_MODEL = {
  preset: 'neutral',
  title: 'Where the drop-off happens',
  countLabel: '3 notes',
  rowVisual: 'bar',
  actorKind: 'person',
  suppressedGroups: 2,
  items: [
    { label: 'Approach to green reading', valueLabel: '-27 pts', barPct: 27, tone: 'err', statusLabel: 'Largest drop' },
    { label: 'Abandoned green reads', valueLabel: '38%', barPct: 38, tone: 'warn', statusLabel: 'Mostly par 4s' },
    { label: 'Holes 12 and 16', valueLabel: '41%', barPct: 41, tone: 'err', statusLabel: 'Abandoned reads' },
  ],
} as const

export const GOLF_FUNNEL_MODEL = {
  preset: 'neutral',
  title: 'Hole funnel, share of holes started',
  insight: 'Largest drop: approach to green reading, -27 points.',
  actorKind: 'person',
  suppressedGroups: 2,
  steps: [
    { label: 'Tee shot', percent: 100, countLabel: '18,420 holes' },
    { label: 'Approach to green', percent: 71, countLabel: '13,078 holes' },
    { label: 'Green reading started', percent: 44, countLabel: '8,105 holes', snag: true },
    { label: 'First putt taken', percent: 28, countLabel: '5,158 holes' },
    { label: 'Holed out', percent: 22, countLabel: '4,052 holes' },
  ],
  suggestedPrompts: [
    'Where do players skip reading the green?',
    'Which holes lose the most putts after a missed read?',
    'Compare green-reading drop-off for par 3s and par 4s',
  ],
} as const

export const FACTORY_METRIC_MODEL = {
  preset: 'neutral',
  windowLabel: 'Last 7 days, night shift',
  headline: 'Shift 2 stall breakdown',
  kpis: [
    { value: '62%', label: 'throughput vs target' },
    { value: '23', label: 'stalls' },
    { value: '41', label: 'devices' },
  ],
  heroVisual: {
    kind: 'none',
    title: 'Line throughput vs target',
    scoreLabel: '62%',
    subtitle: 'Night shift output against the 420 unit target.',
  },
} as const

export const FACTORY_BREAKDOWN_MODEL = {
  preset: 'neutral',
  title: 'Station throughput, units per hour vs target',
  countLabel: '5 stations',
  rowVisual: 'bar',
  actorKind: 'device',
  suppressedGroups: 4,
  items: [
    { label: 'Station 1 infeed', valueLabel: '98%', barPct: 98, tone: 'ok', statusLabel: '412 / 420' },
    { label: 'Station 2 press', valueLabel: '92%', barPct: 92, tone: 'ok', statusLabel: '388 / 420' },
    { label: 'Station 3 weld', valueLabel: '65%', barPct: 65, tone: 'err', statusLabel: 'stall point' },
    { label: 'Station 4 inspect', valueLabel: '63%', barPct: 63, tone: 'warn', statusLabel: '266 / 420' },
    { label: 'Station 5 pack', valueLabel: '62%', barPct: 62, tone: 'warn', statusLabel: '259 / 420' },
  ],
} as const

export const FACTORY_FUNNEL_MODEL = {
  preset: 'neutral',
  title: 'Work order progression',
  insight: 'Station 3 weld stalled 23 times, median 6 min each.',
  actorKind: 'device',
  suppressedGroups: 4,
  steps: [
    { label: 'Infeed', percent: 98 },
    { label: 'Press', percent: 92 },
    { label: 'Weld', percent: 65, snag: true },
    { label: 'Inspect', percent: 63 },
    { label: 'Pack', percent: 62 },
  ],
  suggestedPrompts: [
    'Why does station 3 stall after changeover?',
    'Which stall reasons repeat on shift 2?',
    'Compare station 3 stalls across shift 1 and shift 2',
  ],
} as const

export const AGRI_METRIC_MODEL = {
  preset: 'neutral',
  windowLabel: 'Last 7 days, 24 zones',
  headline: 'Missed irrigation summary',
  kpis: [
    { value: '84%', label: 'on-time cycles' },
    { value: '9', label: 'missed cycles' },
    { value: '12', label: 'controllers' },
  ],
  heroVisual: {
    kind: 'score_ring',
    title: 'On-time completion',
    scoreLabel: '84%',
    subtitle: 'Scheduled cycles completed on time.',
  },
} as const

export const AGRI_BREAKDOWN_MODEL = {
  preset: 'neutral',
  title: 'Zone conformance, on-time cycles',
  countLabel: '5 zones',
  rowVisual: 'bar',
  actorKind: 'device',
  suppressedGroups: 1,
  items: [
    { label: 'Zone A north orchard', valueLabel: '96%', barPct: 96, tone: 'ok', statusLabel: 'On time' },
    { label: 'Zone B south orchard', valueLabel: '91%', barPct: 91, tone: 'ok', statusLabel: 'On time' },
    { label: 'Zone C vineyard rows 1-20', valueLabel: '74%', barPct: 74, tone: 'warn', statusLabel: 'Watch' },
    { label: 'Zone D vineyard rows 21-40', valueLabel: '58%', barPct: 58, tone: 'err', statusLabel: 'Needs a fix' },
    { label: 'Zone E greenhouse', valueLabel: '99%', barPct: 99, tone: 'ok', statusLabel: 'On time' },
  ],
} as const

export const AGRI_FUNNEL_MODEL = {
  preset: 'neutral',
  title: 'Valve path for zone D',
  insight: 'Zone D missed 9 of 21 scheduled cycles, 6 of them overnight.',
  actorKind: 'device',
  suppressedGroups: 1,
  steps: [
    { label: 'Schedule fired', percent: 100, countLabel: '21' },
    { label: 'Valve D-3 opened', percent: 76, countLabel: '16' },
    { label: 'Flow detected', percent: 57, countLabel: '12', snag: true },
    { label: 'Cycle completed', percent: 57, countLabel: '12' },
  ],
  suggestedPrompts: [
    'Why did valve D-3 stop opening overnight?',
    'Which zones are trending toward missed cycles?',
    'Show soil moisture for zone D over the last 7 days',
  ],
} as const

export const GOLF_APPROVAL_MODEL = {
  pending: [
    {
      key: 'hcp_band',
      inferredType: 'string',
      firstSeen: '2026-12-20T15:04:05Z',
      seenCount: 412,
      suggestedDescription: 'hcp band',
    },
    {
      key: 'green_speed',
      inferredType: 'string',
      firstSeen: '2026-12-22T09:10:00Z',
      seenCount: 37,
      suggestedDescription: 'green speed',
    },
    {
      key: 'club_speed_mph',
      inferredType: 'number',
      firstSeen: '2026-12-22T09:12:00Z',
      seenCount: 48,
      suggestedDescription: 'club speed mph',
    },
    {
      key: 'fairway_hit',
      inferredType: 'boolean',
      firstSeen: '2026-12-23T11:00:00Z',
      seenCount: 48,
      suggestedDescription: 'tee shot in fairway',
    },
  ],
  pendingTruncated: false,
  appliesFromNote: 'Approved fields apply to events received after approval.',
} as const

export const FACTORY_APPROVAL_MODEL = {
  pending: [
    {
      key: 'torque_nm',
      inferredType: 'number',
      firstSeen: '2026-12-21T08:00:00Z',
      seenCount: 86,
      suggestedDescription: 'fastener torque nm',
    },
    {
      key: 'cell_ok',
      inferredType: 'boolean',
      firstSeen: '2026-12-21T08:04:00Z',
      seenCount: 86,
      suggestedDescription: 'cell passed check',
    },
  ],
  pendingTruncated: false,
  appliesFromNote: 'Approved fields apply to events received after approval.',
} as const

export const WEB_COPY_MARKERS = [
  'Golden Path',
  'active today',
  'smooth visits',
  'to load',
  'Checkout',
  'Safari',
  'Landing',
  'Pricing',
  'visitor',
  'homepage',
  'Your product is fast',
] as const
