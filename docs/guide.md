# foggle

Slot-based widget personalization for React, plus a build report that says
which widgets are worth splitting or deferring.

foggle is two things that share one data contract:

1. **A runtime.** `<FoggleSlot>` renders widgets in a per-user order and load
   mode, inside fixed guards, and records impressions and interactions. It
   works with React Router, any other router, or none.
2. **A widget audit.** A CLI that reads an esbuild metafile and maps
   bundle bytes to widgets, so "this widget is dead weight" is a number, not an
   opinion.

Read [`spec/MVP.md`](../spec/MVP.md) first. It is the contract; this guide is
the tour. For the short version, see the [root README](../README.md).

## Status

v0.1, the working slice described in the spec. Profiles resolve on device.
There is no server, collector, warehouse or federation runtime dependency yet;
`statsSync` is a client seam for a future stats service. `demo/` is a runnable
Northstar consumer-finance app, and the dashboard in `dashboard/` is a live
"foggle Studio" that embeds that app and computes its report from a real
esbuild metafile plus events captured in the browser.

## Layout

```
packages/core          pure TS: ordering, guards, stats, events, vitals, sinks, sources
packages/react         FoggleProvider, FoggleSlot, useFoggleWidget, vitals observer
packages/audit   esbuild metafile -> widget byte report + suggestions + CLI
dashboard/             live Studio: real demo app + real metafile + live report, suggestions, events
demo/                  Northstar widget app, shared with the Studio
site/                  static marketing landing page (pnpm site, port 5175)
docs/guide.md          this full guide
spec/MVP.md            the contract
```

## Install and test

Install the published package:

```bash
npm install foggle
```

Work in this repo:

```bash
pnpm install
pnpm test        # vitest, no browser needed
pnpm typecheck   # tsc -b
```

Repo development still imports the workspace packages `@foggle/core` and `@foggle/audit`. Published apps import `foggle/core` and `foggle/audit`.

## Use it

Drop a slot in. No provider, no config, no behavior change:

```tsx
import { FoggleSlot } from 'foggle'

<FoggleSlot id="promo.carousel" component={PromoCarousel} />
```

Add a provider to switch on ordering and impression tracking:

```tsx
import { FoggleProvider, FoggleSlot } from 'foggle'
import { beaconSink } from 'foggle/core'

<FoggleProvider
  config={config}
  userId={hashedUserId}
  sinks={[beaconSink('/api/foggle')]}
>
  <FoggleSlot name="home.feed" components={{ 'promo.carousel': PromoCarousel }} />
</FoggleProvider>
```

Router-agnostic by default: the History API is the source. React Router,
TanStack Router, Next and Remix all drive it, so no adapter is required.
Pass `source` for tests or a custom router.

Remote widget loading (for example Module Federation) is a seam:

```tsx
<FoggleProvider
  config={config}
  userId={hashedUserId}
  loadWidget={(id) => loadRemote(remotes[id]).then((m) => m.default)}
>
```

The profile carries widget ids only, never remote URLs. The loader maps ids to
allowlisted remotes. Each load attempt emits one `load` event with `remoteStatus`
and `loadMs`; a rejection also emits an `error` event with the failure message.

## Personalization

Ranking reads named signals stored on each widget. The default rules count `click` and `enter`, with a linear curve and a 14 day half-life. Override them on `ranking.signals`:

```ts
ranking: {
  signals: [
    { signal: 'click', weight: 1, measure: { kind: 'count' }, curve: { kind: 'linear' } },
    { signal: 'purchase', weight: 2, measure: { kind: 'value', unit: 10 }, curve: { kind: 'log' } },
    { signal: 'click', weight: 1, measure: { kind: 'rate', per: 'impression' } },
  ],
  positionBias: false,
  cadence: { mode: 'session', cooldownMs: 0, minSignals: 1, hysteresis: 0 },
}
```

`measure` is `count`, `rate` per impression, or `value`. `curve` is `linear`, `log`, `sqrt`, or `cap`. Each signal rule may also set `halfLifeDays`. A widget can set `ranking.weight`, `ranking.baseline`, and its own `ranking.signals`. Set `positionBias: true` to correct impression rates with the examination curve.

`cadence.mode` defaults to `session`. The provider resolves the order once after hydration and holds it for the rest of the session while it keeps recording stats. `live` re-resolves as qualifying signals arrive. `interval` re-resolves only after `cooldownMs`. `minAgeMs`, `minSignals`, `minImpressions`, `hysteresis`, and `maxMove` gate movement. `Profile.reorderedAt` stores the last actual order change.

`recordSignal(widgetId, signal, value?, meta?)` on the runtime, and `recordSignal(signal, value?, meta?)` from `useFoggleWidget`, write any signal name. `autoTrack={{ dwell: true }}` records continuous visible dwell in milliseconds. Dwell capture is off by default.

`<FoggleProvider scoreWidget={(ctx) => number}>` replaces the default score. A non-finite return falls back to `ctx.defaultScore`. Pinned widgets, locked widgets, rank bounds, exposure, `maxMove`, cooldown, byte budget, and `assertProfile` still run after the hook.

## Auto-tracking

`autoTrack` on `FoggleProvider` controls automatic interaction capture for slot content. The default records clicks. Pass `false` to disable capture. Manual `recordInteraction(type?, meta?)` from `useFoggleWidget` keeps working either way.

Pass an object for more:

```tsx
<FoggleProvider
  autoTrack={{
    keyboard: true,
    events: ['submit', 'change'],
    detail: true,
    env: true,
    actions: { '.wallet-transfer': 'wallet.transfer.open' },
  }}
>
```

- `keyboard` records Enter/Space on non-native controls. Native buttons and links already emit a click.
- `events` adds named native event types.
- `detail` merges a widget descriptor (`widgetName`, `component`, `description`) and an element descriptor (`source`, `element`, `role`, matched `action`) into the event `meta`.
- `env` merges coarse environment data (`userAgent`, `platform`, `language`, `viewport`, `url` without query or hash).
- `actions` maps a selector to an action name. `data-action` on the element wins.

Capture never includes text content, input values, or query strings. Engagement types (`click`, `dblclick`, `keydown`, `submit`, `change`) move stats. Every other captured type is recorded as activity only. Ranking counts accessible activations of a call to action: a click, including the click a native button or link sends when Enter or Space activates it, and Enter on a non-native control. Space on a non-native control does not change rank. View impressions are recorded and never change rank.

### Event taxonomy

The five-field Core Event Taxonomy Spine (`CoreEventTaxonomy`) has four required fields and one optional field:

| Field | Required | Meaning |
| --- | --- | --- |
| `event_name` | Yes | Past-tense event name, such as `wallet_clicked`. |
| `object` | Yes | The widget, role, element, or other object involved. |
| `action` | Yes | The past-tense action, such as `clicked`. |
| `surface_hierarchy` | Yes | The surface path, serialized as a string such as `studio/lab/demo`. |
| `object_detail` | No | Additional detail about the object. |

`ui_object_detail` and `ui_access_point` are optional UI-only extensions outside this core spine (`UiEventTaxonomyExtensions`). An event taxonomy with UI extensions is `EventTaxonomy`, the intersection of the two types.

Callers can pass `surface_hierarchy` as a slash-delimited string (`"studio/lab/demo"`) or a readonly array (`["studio", "lab", "demo"]`) through core `client.track()`, React interaction metadata, or `describeEventTaxonomy({ surfaceHierarchy, ... })`. The SDK serializes both forms to one string, so every wire property remains a flat primitive.

A valid hierarchy contains 1–8 segments of lowercase ASCII letters and digits, separated within a segment by single underscores. A route placeholder may start with `:`, as in `:identifier`. The serialized value, including slashes, must be at most 128 UTF-8 bytes. Core tracking rejects uppercase, whitespace, empty segments, and leading, trailing, or repeated slashes. Invalid React metadata omits the supplied hierarchy and uses the current route. Automatic web tracking derives the hierarchy from the privacy-normalized route, lowercases it, replaces other characters with underscores, and keeps the leading segments that fit. The root route becomes `root`.

### Network dependency calls

Set `autoTrack={{ network: true }}` to record `fetch` and `XMLHttpRequest` calls. Without React, call `installNetworkAutoTrack(runtime, options)`.

- Calls to the page host or `firstPartyDependencyHosts` record a normalized path. Other hosts record `/` unless `dependencyPathTemplates` lists templates for that host.
- `pathNormalizer` can only replace segments with `:placeholder` names.
- A call within `correlationWindowMilliseconds` (default 2000) of a click, submit, or key activation shares that interaction's random identifiers.
- Defaults cap capture at 200 calls per page load and 60 per minute. Hard maximums are 500 and 120.
- `propagateTraceTargets` sends `x-foggle-trace-identifier` and `x-foggle-interaction-identifier` to an exact origin and path prefix. Targets must not redirect cross-origin. See the README.

On the server, wrap `fetch` and flush before the handler returns. `createTrackedFetch` also records `/` for hosts outside `firstPartyDependencyHosts` with no templates. `trackDependencyCall` keeps the normalized path you pass.

```ts
import { cloudSink, createEmitter, createTrackedFetch, emitDependencyCallsTo, readFoggleTraceHeaders } from 'foggle/core'

const emitter = createEmitter({ sinks: [cloudSink({ endpoint, writeKey: serverWriteKey })], maxBatch: 20 })
const trackedFetch = createTrackedFetch({
  emitDependencyCall: emitDependencyCallsTo(emitter),
  dependencyPathTemplates: { 'api.stripe.com': ['/v1/charges'] },
  readIncomingTrace: () => readFoggleTraceHeaders(request.headers),
})
```

## Events, consent, and vitals

`FoggleProvider` takes a few optional props for a production telemetry path:

```tsx
<FoggleProvider
  config={config}
  userId={hashedUserId}
  buildId={buildId}                                  // joins beacons to the byte report
  consent={() => consentPlatform.hasConsent('analytics')}
  statsSync={statsSync}                              // optional { loadStats, saveStats }
  sinks={[beaconSink('/api/foggle')]}
  flushIntervalMs={5000}
  loadWidget={(id) => loadRemote(remotes[id]).then((m) => m.default)}
>
```

- **`consent`** gates event collection live. When omitted, events are still
  collected. When false, `emit` buffers nothing; if consent is revoked,
  buffered events are discarded on the next flush. `consent` may be a boolean
  or a function read at emit/flush time.
- **`anon`** is opt-in. The SDK mints and attaches an anonymous id only when
  consent is explicit (`true`, or a function that returns `true`). Omitting
  consent, passing `false`, or a caller-supplied `anon` on an event cannot
  bypass that gate. Revoking consent clears the stored id. Whitespace-only
  caller `anon` values are ignored.
- **`cloudSink({ endpoint, writeKey })`** posts batches to an `https:` ingest
  URL. Plain `http://` is rejected, except opted-in `http://localhost` /
  `http://127.0.0.1` for local development. The public write key travels only
  in the JSON body, never in the URL or request headers. When consent drops to
  omitted, queued events lose `anon` before the next flush or unload beacon.
  When consent becomes `false`, the queued batch is dropped and nothing is
  posted. The same live consent check runs before each retry after a 5xx/429
  backoff.
- **`buildId`** is attached to every event so reports can be joined to a
  bundle, and **`sampleRate`** records the inverse probability of sampling.
- **`statsSync`** loads an authoritative per-user stats snapshot once after
  mount and saves after local stats changes. Without it, stats stay
  device-local.
- **Vitals** are on by default (`vitals={false}` to disable): `foggle` observes
  LCP, INP, CLS, TTFB, FCP and TBT and emits `vital` events when the page hides
  or unloads, mapping each to the nearest `[data-foggle-widget]` ancestor.
- Events are flushed every `flushIntervalMs`, on `pagehide`, when the tab is
  hidden, and when the provider unmounts.

## Demo

```bash
pnpm demo   # builds the demo and serves http://localhost:5173
```

The demo is a Northstar consumer-finance app (`demo/src/main.tsx` shell,
`demo/src/experience.tsx` product surface): sidebar, greeting, four summary
cards, and a live widget feed of seven real components. A mode switch renders
the same slot three ways:

- **Personalized**. `FoggleProvider` with live ranking, load guards, consent
  gate, `statsSync`, and vitals. Clicks and Enter update the order immediately.
- **Holdout**. Provider with `rollout.holdout` forced to 1: original order,
  events and vitals still flowing.
- **On refresh**. Provider with session cadence: the order stays fixed while you
  interact and re-resolves on a page refresh. Events and vitals still flow, and
  the selected mode persists across reloads.

The **Under the hood** inspector shows the resolved order with reason and load
mode chips, profile id, bucket, live event list, and controls to revoke consent
or force the remote support widget (`help.link`, loaded through `loadWidget`) to
fail. The standalone demo topbar and the Studio sidebar capture card hold
**Reset demo**, which clears `localStorage`, rotates the session id and restores
the default demo state. Impressions land after a card is half visible for one
second; clicks record interactions.
Opening `demo/dist/index.html` directly from disk also works (it falls back to a
manual source, since `file://` cannot use `pushState`).

## Map bytes to widgets

```bash
# 1. point foggle at your widget paths
cat > widgets.json <<'JSON'
[
  { "id": "promo.carousel", "patterns": ["src/widgets/promo/"] },
  { "id": "insights.chart", "patterns": ["src/widgets/insights/*"] }
]
JSON

# 2. run it against an esbuild metafile
pnpm report \
  --metafile meta.json \
  --map widgets.json \
  --events events.json \
  --out foggle-report.json \
  --markdown foggle-report.md \
  --brief foggle-agent-brief.md \
  --plan foggle-agent-plan.json
```

The report gives each widget its own bytes, its share of shared modules,
whether it is code-split, its position-corrected engagement, and a verdict:

| Verdict | Meaning |
| --- | --- |
| `keep` | below `minBytes`, or engaged (corrected CTR ≥ `minCtr`) |
| `split` | co-bundled with sibling widgets; split before deferring |
| `defer` | split, above `minBytes`, and low engagement (0 interactions or corrected CTR < `minCtr`) |
| `insufficient-data` | split, but fewer than `minImpressions` effective impressions |

`effective impressions` are raw impressions weighted by examination
probability, the same evidence behind corrected CTR. `deadBytes` is
`allocatedBytes × (1 − min(1, correctedCtr))`. The verdict is a usage and
packaging diagnosis, not a federation order: Module Federation is only one
optional way to deliver a deferred widget via `loadWidget`. Sampled events are
weighted back by `1 / sampleRate`; add `--build <buildId>` to join only one
build's events. Thresholds are explicit: `--min-bytes` (default 20000),
`--min-impressions` (100 effective impressions), `--min-ctr` (0.02).

Generate a demo metafile with `pnpm fixture`, then run the report against
`fixtures/generated/metafile.json`.

## Let an agent act on the suggestions

foggle emits an **agent brief**: a deterministic Markdown work order built from
the report and `suggestWidgets`, written for a coding agent to read and execute.
`renderAgentBrief(report, suggestions, { lazyBytes, intentBytes, notes })` is
exported from `foggle/audit`; `createAgentPlan(...)` is the JSON
companion (`{ v: 1, thresholds, report, suggestions }`).

```bash
foggle-report --metafile meta.json --map widgets.json --events events.json \
  --brief foggle-agent-brief.md --plan foggle-agent-plan.json
```

`--lazy-bytes` and `--intent-bytes` (defaults 100000 and 150000) match the
options passed to `suggestWidgets`, so the brief and the suggestion list cannot
drift apart.

The brief is grouped into **Do now (high priority)** (`split`, `defer`),
**Next (medium priority)** (`lazy-load`), **Measure first (no code change)**
(`collect-data`) and **Keep as is (no action)** (`keep`). Each work item carries
the evidence, the exact change, what not to do, and a "Done when" check for the
next report. Every brief also includes the rules (change only named widgets,
never edit generated bundles, never change guards/ranking/rollout/thresholds,
never add Module Federation unless asked, preserve ids/tracking), the verify
commands, and a reference table for every widget.

| Suggestion | Agent action | Done when |
| --- | --- | --- |
| `split` | give the widget its own build entry or import boundary so its own modules leave the shared chunk | next report shows `split: true` and `coBundledWith: []` |
| `defer` | set `loadMode` to the suggested value (`visible` or `intent`) on the widget entry in the foggle config | the widget resolves with that load mode and the build/tests pass |
| `lazy-load` | same config change; after any required split first | widget resolves with the suggested load mode |
| `collect-data` | no code change; keep the widget visible, check `buildId` and consent | enough effective impressions for a `defer` or `keep` verdict |
| `keep` | none | n/a |

In the Studio's **Suggestions** tab, the *Hand this plan to a coding agent*
panel turns the live report + suggestions into the same brief: **Copy brief**
places the Markdown on the clipboard (with a download fallback when the
clipboard is unavailable), **Download .md** saves the brief, and **Download
.json** saves the `createAgentPlan` bundle. The brief contains no secrets and
no events beyond the aggregate numbers already shown in the Studio.

## Dashboard (foggle Studio)

```bash
pnpm dashboard   # builds the studio and serves http://localhost:5174
```

The dashboard is a live, client-only "foggle Studio" (`dashboard/dist`, bundle
and CSS included). It has no fixture report and no "load report JSON" flow.
Instead `dashboard/build.mjs` does two real things on every build:

1. Runs esbuild over the six demo widget entry points (`demo/src/widgets/*`,
   with `tips.ts` deliberately exporting `tip.survey` and `quick.tip` together)
   in memory to produce a real metafile, and injects it into the bundle.
2. Bundles the studio and the shared `<DemoExperience>` from `demo/src/`.

The workspace card in the sidebar carries a two-option **Scope** control.
**Personalized** is the browser-local Studio described below. **Global** is the
seam for the dev backend's global routing and global usage; no backend read
client ships yet, so Global shows a coming-soon shell and never falls back to
local data. When the backend is wired, activity from this browser will count in
Global once the backend receives it, never by merging the local event store
into backend aggregates.

In Personalized scope the app mounts the same Northstar widget feed as the
standalone demo (kept alive while you switch tabs) and recomputes
`analyze({ metafile, widgets, events, buildId, minBytes, minImpressions, minCtr })`
and `suggestWidgets(report, { lazyBytes, intentBytes })` from that browser's
persisted events on every 300ms flush. Views:

- **Live demo**. The full Northstar experience with its inspector. Scrolling
  the feed records impressions, clicks record interactions, and the "Fail
  remote load" switch exercises `loadWidget`'s error path.
- **Overview**. Live metric cards (widget bytes, events captured, interaction
  rate, support remote state from `load`/`error` events, vitals count),
  engagement bars per widget, top three suggestions, live verdict counts, and
  recent events.
- **Suggestions**. The full ranked `suggestWidgets` list with kind filters,
  the active thresholds (`minBytes`, `minImpressions`, `minCtr`, `lazyBytes`,
  `intentBytes`), a guide explaining `split` / `defer` / `keep` /
  `insufficient-data`, and the agent handoff panel (Copy brief, Download .md,
  Download .json).
- **Widgets**. Build totals (output, allocated to widgets, shared between
  widgets, infrastructure, unowned), plus a per-widget table: verdict, byte
  allocation with own/shared breakdown, split status and co-bundled siblings,
  raw and effective impressions, interactions, raw and corrected CTR,
  exposure, bytes per interaction, dead bytes, and reason tokens.
- **Events**. Counts by kind, kind filters, and the raw event stream with
  tokens for position, load mode, bucket, interaction type, remote status,
  load time, error, route, `buildId`, and `sampleRate`.

Thresholds are tuned to the demo's real widget bundles (`MIN_BYTES = 750`,
`MIN_IMPRESSIONS = 3`, `MIN_CTR = 0.02`, `LAZY_BYTES = 1_800`,
`INTENT_BYTES = 2_100` in `dashboard/src/main.tsx`) because the demo widgets
are tiny once minified. With no usage events, every split widget above
`MIN_BYTES` is `insufficient-data` (or `split` if co-bundled); once a widget
has 3 effective impressions, low corrected CTR turns it into a high-priority
`defer`, and an interaction keeps it. `help.link` stays `keep` below
`MIN_BYTES`.

Ranked suggestions are derived live by `suggestWidgets(report)` in
`foggle/audit`:

| Suggestion | Priority | Rule |
| --- | --- | --- |
| `split` | high | verdict is `split` (co-bundled with siblings) |
| `defer` | high | verdict is `defer` (split, large, low engagement); includes `loadMode` and `savingBytes` |
| `lazy-load` | medium | large widget (default ≥ 100 kB allocated) with verdict `split`, `insufficient-data`, or `keep`; `loadMode` is `intent` at ≥ 150 kB, else `visible` |
| `collect-data` | medium | verdict is `insufficient-data` |
| `keep` | low | engaged or below `minBytes` |

A `defer` widget does not also get a `lazy-load` suggestion: the defer action
already carries the loading strategy. Thresholds are options on
`suggestWidgets(report, { lazyBytes, intentBytes })` and are not hidden policy.
The report's `minBytes`, `minImpressions`, and `minCtr` are echoed into the
suggestion copy; suggestion copy uses effective impressions wherever
`minImpressions` is compared to evidence.

The CLI still produces a standalone report JSON/Markdown from any metafile and
event log; the Studio does not ingest report files. The Studio's Suggestions
view also offers **Copy brief / Download .md / Download .json** for the agent
brief described above.

## Accessibility

The demo and Studio share one palette and target WCAG 2.2 AA contrast:

- Body and meta text tokens (`--ink`, `--ink-soft`, `--muted` `#56605a`,
  `--faint` `#5f6963`) are ≥ 4.5:1 on every surface they appear on: white
  cards, ivory canvas, paper/inset surfaces and semantic soft tints.
  `--faint` has 5.7:1 on white and 4.9:1 on the darkest inset surface. Large
  text only needs 3:1 and clears it comfortably.
- Semantic text uses the `-ink` tokens on their `-soft` tints (all ≥ 6.6:1),
  and solid accents that carry white text (`--accent`, `--positive`,
  `--amber`, `--danger`) are ≥ 5:1.
- Non-text contrast (1.4.11) is handled by separate tokens: interactive
  control borders use `--control-line` `#857f74` (4.0:1 on white, 3.5:1 on
  canvas, 3.4:1 on inset surfaces) for secondary buttons, filter/amount
  chips, icon buttons, segmented controls, kind/priority/count pills and
  inputs; switch tracks use the same token; selected states add an inset
  accent bar or accent/ink fill. Data bars use `--bar-muted` `#687fd2`
  (3.8:1 on white, 3.2:1 on inset surfaces). Decorative hairlines
  (`--line`, `--line-soft`) stay light.
- Focus indicators are a 2px `--accent` outline with offset on every
  interactive element; disabled controls are exempt and use readable muted
  text at full opacity.

Contrast was audited in the browser against computed styles across every
Studio tab and the demo's interactive states (wallet panels, help center and
chat, promo CTA, survey answer/change, redeemed state, remote failure,
consent off). Tests cover behavior, not pixels; re-run a contrast check if
you change the tokens.

## What the guards do

A resolved profile is rejected by `assertProfile` unless:

- every widget appears once, in its own slot;
- pinned widgets are at the front, locked widgets at their declared index;
- positions respect `rank.min`/`rank.max`;
- eager bytes stay under `aboveFoldMaxBytes`;
- eager remotes stay under `maxConcurrentRemotes`;
- under-exposed widgets are forced back into view.

Ordering, exposure and loading are separate decisions. That separation is what
stops "personalization" from turning into "hide things from people".

## License

MITNC-1.0 (MIT + NO CLAUDE, source-available). See [`LICENSE`](../LICENSE).

To publish `0.1.1` from this repo:

```bash
npm login
pnpm pack:npm
cd dist-npm
pnpm publish
```
