<div align="center">

<img src="site/brand/foggle-mascot-v2-c.png" width="120" alt="Foggy, the Foggle mascot">

<h1><img src="site/brand/foggle-icon-a.png" width="32" height="32" alt="" align="absmiddle" /> foggle</h1>

**Make it sticky. Keep it fast.**

Put what people actually use first, cut dead weight, and load every asset only when it's needed.

[Live Studio](https://foggle.turinglamarr.xyz/studio/) · [How](https://foggle.turinglamarr.xyz/engineers/) · [Docs](https://foggle.turinglamarr.xyz/docs/) · [Deck](https://foggle.turinglamarr.xyz/deck/) · [npm](https://www.npmjs.com/package/foggle)

[![npm version](https://img.shields.io/npm/v/foggle.svg)](https://www.npmjs.com/package/foggle)

</div>

foggle is slot-based widget personalization for React, plus a build report that shows which widgets are worth splitting or deferring. `<FoggleSlot>` renders widgets in a per-user order and load mode inside fixed guards. `<FoggleProvider>` is optional, so you can adopt slots one at a time.

## Install

```bash
npm install foggle
```

Drop in a slot:

```tsx
import { FoggleSlot } from 'foggle'

<FoggleSlot id="promo.carousel" component={PromoCarousel} />
```

React 18 or newer is an optional peer dependency. Import the React runtime from `foggle` or `foggle/react`, the TypeScript core from `foggle/core`, and the widget audit from `foggle/audit`.

Add a provider for ordering, guards, tracking, and consent:

```tsx
import { FoggleProvider, FoggleSlot } from 'foggle'
import { beaconSink } from 'foggle/core'

<FoggleProvider
  config={config}
  userId={hashedUserId}
  buildId={buildId}
  consent={() => consentPlatform.hasConsent('analytics')}
  sinks={[beaconSink('/api/foggle')]}
  loadWidget={(id) => loadRemote(remotes[id]).then((m) => m.default)}
>
  <FoggleSlot name="home.feed" components={{ 'promo.carousel': PromoCarousel }} />
</FoggleProvider>
```

## Dependency tracking

`autoTrack.network` records `fetch` and `XMLHttpRequest` calls as `$dependency_call` events. It is off by default. Foggle Cloud also requires `dependencyCallTrackingEnabled` on the project.

```tsx
<FoggleProvider autoTrack={{ network: { propagateTraceTargets: [{ origin: 'https://api.example.com', pathPrefix: '/v1' }] } }} {...props} />
```

`propagateTraceTargets` is empty by default. Each target receives random trace identifiers, never a session ID. Do not list endpoints that redirect to another origin: browsers forward these headers across cross-origin redirects. An API on another origin must allow `x-foggle-trace-identifier`, `x-foggle-interaction-identifier`, and, if used, `traceparent` in its CORS configuration.

## Try locally

```bash
pnpm install
pnpm demo
pnpm dashboard
pnpm site
pnpm test
```

## Go deeper

- [Developer docs](https://foggle.turinglamarr.xyz/docs/)
- [How](https://foggle.turinglamarr.xyz/engineers/)
- [`docs/guide.md`](docs/guide.md)
- [`spec/MVP.md`](spec/MVP.md)
- MITNC-1.0 license (MIT + NO CLAUDE, source-available). See [`LICENSE`](./LICENSE)
