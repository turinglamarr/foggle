---
name: integrate-foggle-sdk
description: Integrate the Foggle SDK into a web, React, or server codebase in one step. Scans the app for key UI flows and third-party dependencies, wires opt-in autoTrack, privacy zones, and header-free dependency call tracking.
---

# Integrate Foggle SDK

Use this single workflow to wire Foggle telemetry into any web, React, or server app. Keep the onboarding to one pass and branch only on the setup snippet for the host stack.

## Step 1: Scan the codebase

Before editing code, scan the repository for:

1. **Key UI flows:** primary routes, onboarding, checkout, search, forms, and conversion buttons. Map each route template (for example `/checkout`, `/settings`) to a plain-English `flow_name`.
2. **Third-party and internal dependencies:** browser `fetch` / `XMLHttpRequest` calls and server vendor SDKs (Stripe, Supabase, Plaid, OpenAI, internal APIs).
3. **Sensitive UI subtrees:** login, password, MFA/OTP, payment card entry, SSN, or personal profile fields that must be wrapped in `<FoggleIgnore>` or `data-foggle-ignore` / `data-foggle-mask`.
4. **Team ownership:** choose one concise, organization-defined `owner` slug per app or feature area (for example `commerce/checkout-pod`). Never use a person's name or email.

## Step 2: Add the setup snippet (branch only on stack)

`autoTrack` defaults to `false`. Pass `autoTrack: true` to enable full opt-in rich capture (clicks, keyboard Enter/Space, submits, coarse environment buckets, dwell buckets, SPA navigation, scroll depth, Core Web Vitals, scrubbed runtime errors, and header-free browser dependency calls). Disable any category with `false` (for example `autoTrack: { dwellTiming: false, runtimeErrors: false }`), or capture browser dependency calls alone with `autoTrack: { dependencyCalls: true }`.

### React (`pnpm add foggle`)

```tsx
import { FoggleIgnore, FoggleProvider, FoggleSlot, cloudSink } from 'foggle'

export function App({ children, hasConsent }: { children: React.ReactNode; hasConsent: boolean }) {
  return (
    <FoggleProvider
      config={foggleConfig}
      userId={userId}
      owner="commerce/platform"
      consent={hasConsent}
      autoTrack={true}
      sinks={[cloudSink({ endpoint: process.env.NEXT_PUBLIC_FOGGLE_ENDPOINT!, writeKey: process.env.NEXT_PUBLIC_FOGGLE_WRITE_KEY! })]}
    >
      <FoggleSlot id="checkout.summary" owner="commerce/checkout-pod">
        <button type="button" data-action="checkout.submit" data-foggle-label="Complete order">
          Complete order
        </button>
      </FoggleSlot>
      <FoggleIgnore>
        <PaymentCardForm />
      </FoggleIgnore>
      {children}
    </FoggleProvider>
  )
}
```

### Vanilla Web (`pnpm add @foggle/web @foggle/core`)

```ts
import { cloudSink, createEmitter } from '@foggle/core'
import { createWebAutoTracker, historySource } from '@foggle/web'

const source = historySource()
const emitter = createEmitter({
  sinks: [cloudSink({ endpoint: FOGGLE_ENDPOINT, writeKey: FOGGLE_WRITE_KEY })],
  consent: () => readUserConsent(),
  owner: 'commerce/platform',
})

const tracker = createWebAutoTracker(
  {
    emitEvent: (event, properties, envelope) => emitter.emit({ event, properties, ...envelope }),
    readEventConsent: () => readUserConsent(),
    readSessionIdentifier: () => currentSessionId(),
    readRedactedFields: () => ['url.query'],
    readIdentityGeneration: () => currentIdentityGeneration(),
    readRoute: () => source.getLocation().pathname,
    locationSource: source,
  },
  { autoTrack: true, owner: 'commerce/platform', consent: () => readUserConsent() },
)
```

Mark HTML subtrees with `data-foggle-slot`, `data-foggle-widget`, `data-foggle-owner`, `data-action`, `data-foggle-label`, `data-foggle-ignore`, or `data-foggle-mask`. Call `tracker.revokeConsent()` immediately when consent is withdrawn.

### Server / Edge (`import { createServerFoggleClient } from 'foggle/server'` or `'@foggle/core/server'`)

```ts
import { createServerFoggleClient } from 'foggle/server'

const foggle = createServerFoggleClient({
  endpoint: process.env.FOGGLE_ENDPOINT!,
  writeKey: process.env.FOGGLE_SERVER_WRITE_KEY!,
  owner: 'commerce/platform',
})

export const measureDependencyCall = foggle.measureDependencyCall

const payment = await measureDependencyCall(
  {
    dependencyName: 'stripe',
    operationName: 'payment_intents.create',
    flowName: 'checkout',
    owner: 'commerce/checkout-pod',
    route: '/api/checkout',
  },
  () => stripe.paymentIntents.create(paymentParameters),
)
```

Keep `FOGGLE_SERVER_WRITE_KEY` strictly in server environment variables or a secret manager. Never import `foggle/server` or `@foggle/core/server` into client or browser bundles.

## Step 3: Follow the 4 React tracing rules

1. **One provider at the app root:** mount `<FoggleProvider autoTrack={true} owner="..." consent={...}>` once around the application and forward live consent changes.
2. **Name key surfaces with slots and explicit attributes:** wrap tracked product surfaces in `<FoggleSlot id="..." owner="...">` and tag actions with `data-action` and `data-foggle-label`. Never rely on scraped DOM text.
3. **Isolate sensitive UI with privacy zones:** wrap auth, payment, OTP, and PII forms in `<FoggleIgnore>` (or `data-foggle-ignore` to suppress all events, `data-foggle-mask` to count structure without labels).
4. **Keep telemetry free of secrets and PII:** never pass raw emails, user tokens, request/response bodies, or auth headers into manual events or `owner` tags. Browser and server `$dependency_call` capture is header-free by design.
