# Foggle quickstart: instructions for coding agents

You are a coding agent. A builder has asked you to add Foggle to their app, or
to try Foggle Studio.
Read this file, inspect their real repo, then work one step at a time.

Foggle is a React runtime plus a widget audit. `<FoggleSlot>` can wrap a widget
today and keep rendering it as-is. `<FoggleProvider>` later turns on per-user
ranking, guards, consent, and tracking. `foggle-report` maps bundle bytes to
widgets and writes a brief for you. The human approves every change.

Default to Path A unless they asked to try Studio first.

## How to guide

- Plain words, short steps. Explain each idea in two to four sentences.
- One step at a time. After each step, ask whether to go on or dig in.
- Inspect the user's real repo before editing. Confirm React 18 or newer, the
  bundler (Vite, esbuild, or another tool that can emit an esbuild metafile),
  and the existing feed, dashboard, or widget list.
- Show the real file when it helps: its path and the few lines that matter.
- Ask before installing dependencies.
- Ask before adding telemetry sinks or sending events off the device.
- Never log PII, raw user ids, emails, text content, input values, or query
  strings.
- Pass a hashed `userId`. Never pass a raw email or account id.
- Verify every change with the repo's typecheck, tests, and build.
- When something fails, find the cause and fix it. Do not skip a step.
- Commands below are for macOS and Linux. On Windows, suggest WSL.

## Path A: Integrate Foggle into the user's React app

This is the default path.

### Step 1: Inspect their repo

Open the app. Find:

- React 18 or newer
- The bundler and how production builds run
- The feed, dashboard, or widget list you will wrap
- Existing consent, analytics, and user-id handling

Tell them what you found. Ask before you edit.

### Step 2: Install `foggle`

Ask before installing. Then use the package manager already in the repo:

```bash
npm install foggle
pnpm add foggle
yarn add foggle
```

React 18 or newer is a peer dependency. Import the React runtime from `foggle`.
Import core helpers such as `beaconSink` from `foggle/core`. The `foggle-report`
binary ships with the package.

If the install fails, stop and ask the human. Do not add a git dependency
unless they approve.

### Step 3: Drop in `<FoggleSlot>`

Wrap one widget or one feed. No provider and no config yet.

Single widget:

```tsx
import { FoggleSlot } from 'foggle'

<FoggleSlot id="promo.carousel" component={PromoCarousel} />
```

You can also pass children:

```tsx
<FoggleSlot id="promo.carousel">
  <PromoCarousel />
</FoggleSlot>
```

Feed:

```tsx
<FoggleSlot
  name="home.feed"
  components={{
    'wallet.balance': WalletBalance,
    'promo.carousel': PromoCarousel,
  }}
/>
```

Without `<FoggleProvider>`, a slot renders the component as-is. Adoption stays
incremental. Confirm the screen looks the same, then run typecheck, tests, and
build.

### Step 4: Add `<FoggleProvider>`

Turn on per-user ranking and guards. Keep the same slots.

Write an explicit widget list. Put the guards on the widgets and the config:

- `alwaysShow`: pinned to the front of its slot
- `neverPersonalize`: locked at its declared position
- `rank.min` and `rank.max`: rank bounds
- `exposureFloor`: minimum share of sessions that must show the widget
- `guards.aboveFoldMaxBytes`: eager-byte budget
- `guards.maxConcurrentRemotes`: eager remote cap
- `ranking.maxMovePerWeek`: bounded weekly moves

```tsx
import { FoggleProvider, FoggleSlot } from 'foggle'
import type { FoggleConfig } from 'foggle'

const config: FoggleConfig = {
  version: 1,
  widgets: [
    {
      id: 'wallet.balance',
      slot: 'home.feed',
      order: 0,
      alwaysShow: true,
      loadMode: 'eager',
    },
    {
      id: 'promo.carousel',
      slot: 'home.feed',
      order: 1,
      rank: { min: 1, max: 4 },
      exposureFloor: 0.2,
      loadMode: 'visible',
    },
    {
      id: 'help.link',
      slot: 'home.feed',
      order: 2,
      neverPersonalize: true,
      loadMode: 'idle',
    },
  ],
  ranking: {
    maxMovePerWeek: 2,
  },
  guards: {
    aboveFoldMaxBytes: 84000,
    maxConcurrentRemotes: 2,
  },
  rollout: {
    enabled: true,
    holdout: 0.1,
  },
  privacy: {
    redact: ['url.query'],
  },
}

<FoggleProvider
  config={config}
  userId={hashedUserId}
  buildId={buildId}
  consent={() => consentPlatform.hasConsent('analytics')}
  autoTrack={{ clicks: true, keyboard: true, dwell: true }}
  loadWidget={(id) => loadRemote(remotes[id]).then((module) => module.default)}
>
  <FoggleSlot
    name="home.feed"
    components={{
      'wallet.balance': WalletBalance,
      'promo.carousel': PromoCarousel,
    }}
  />
</FoggleProvider>
```

Prop names and types, verified against this package:

- `config`: `FoggleConfig` with `version: 1` and `widgets`
- `userId`: hashed string
- `buildId`: optional string attached to every event
- `consent`: `boolean` or `() => boolean`, read live
- `autoTrack`: `boolean` or `{ clicks?, keyboard?, events?, detail?, env?, actions?, dwell? }`
- `loadWidget`: optional `(id: string) => Promise<ComponentType<Record<string, unknown>>>`

`autoTrack` records clicks, keyboard activation, and dwell. It never captures
text content, input values, or query strings. Pass `false` to disable automatic
capture.

`loadWidget` is optional. Wire it only when a widget is deferred or remote.
Ask before adding `sinks`. The default keeps events on the device.

Match widget ids to the ids you used on `<FoggleSlot>`. Then run typecheck,
tests, and build.

### Step 5: Audit bundle bytes and write an agent brief

Ask before running a production build that writes a metafile. Point the audit
at an esbuild metafile and a widget map:

```json
[
  { "id": "promo.carousel", "patterns": ["src/widgets/promo/"] },
  { "id": "wallet.balance", "patterns": ["src/widgets/wallet/"] }
]
```

Then run:

```bash
npx foggle-report --metafile meta.json --map widgets.json --events events.json --out report.json --brief foggle-agent-brief.md --plan foggle-agent-plan.json
```

`--events` is optional. Without usage events, large split widgets stay
`insufficient-data`.

Review each verdict with the human:

- `keep`: leave the widget as it is
- `split`: give the widget its own import boundary before deferring it
- `defer`: load it later, after the human approves
- `insufficient-data`: collect more usage before changing code

Read `foggle-agent-brief.md` and `foggle-agent-plan.json`. Apply a change only
after the human approves it. Then rebuild and rerun the report.

### Step 6: Verification checklist

Run the repo's typecheck, tests, and build.

Confirm:

- Pinned widgets stay at the front
- Locked widgets keep their declared position
- Rank bounds hold
- Exposure floors still show under-exposed widgets
- Eager bytes stay under `guards.aboveFoldMaxBytes`
- Weekly moves stay within `ranking.maxMovePerWeek`
- Holdout users keep the declared order, with guards still applied
- Setting `consent` to `false` drops buffered events and sends nothing
- Tracked events contain no PII, text, input values, or query strings

If any check fails, fix it before you stop.

## Path B: Try Foggle Studio locally

Use this path when they want to see Foggle before changing their app.

```bash
git clone https://github.com/turinglamarr/foggle && cd foggle && pnpm install
```

Then:

```bash
pnpm dashboard
```

- Foggle Studio: http://localhost:5174

Hosted, nothing to install:

- Studio: https://foggle.turinglamarr.xyz/studio/
- Docs: https://foggle.turinglamarr.xyz/docs/

Have them open Studio. Point out Personalized, Holdout, and On refresh in the
live Northstar feed, then show the widget verdicts and the agent brief.

## Wrap up

Recap what you inspected, what you changed, and what you verified. Ask before
the next widget, the next sink, or any report-driven edit.
