---
name: integrate-foggle-sdk
description: Integrate the Foggle SDK into a web, React, or server codebase in one step. Scans the app for key UI flows and third-party dependencies, wires opt-in autoTrack, privacy zones, and header-free dependency call tracking.
---

# Integrate Foggle SDK

Use this single workflow to wire Foggle telemetry into any web, React, or server app. Keep the onboarding to one pass and branch only on the setup snippet for the host stack.

## Step 1: Scan the codebase

Before editing code, detect the host stack from `package.json` (React, vanilla web, or server/edge). Then scan the repository for:

1. **Key UI flows:** primary routes, onboarding, checkout, search, forms, and conversion buttons. Map each route template (for example `/checkout`, `/settings`) to a plain-English `flow_name`.
2. **Third-party and internal dependencies:** browser `fetch` / `XMLHttpRequest` calls and server vendor SDKs (Stripe, Supabase, Plaid, OpenAI, internal APIs).
3. **Sensitive UI subtrees:** login, password, MFA/OTP, payment card entry, SSN, or personal profile fields that must be wrapped in `<FoggleIgnore>` or `data-foggle-ignore` / `data-foggle-mask`.
4. **Team ownership:** choose one concise, organization-defined `owner` slug per app or feature area (for example `commerce/checkout-pod`). Never use a person's name or email.

Confirm the discovered flow-to-dependency map with the user before making edits.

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

### Event taxonomy

Automatic tracking attaches the five-field Core Event Taxonomy Spine: required `event_name`, `object`, `action`, and `surface_hierarchy`, plus optional `object_detail`. Treat `ui_object_detail` and `ui_access_point` as separate optional UI-only extensions outside the core spine.

Pass `surface_hierarchy` as `"studio/lab/demo"` or `["studio", "lab", "demo"]`. Use 1–8 clean lowercase segments containing letters, digits, and single underscores; route placeholders such as `:identifier` are also allowed. Keep the serialized value within 128 UTF-8 bytes. The SDK sends a single slash-delimited string to preserve flat event properties.

## Step 3: Follow the 4 React tracing rules

1. **Wrap interactive primitives when needed:** wrap Radix, MUI, or custom interactive primitives in `<FoggleIgnore>` when their internal clicks or submits would otherwise be auto-tracked and you are recording the interaction manually.
2. **Mark call sites only:** put `<FoggleIgnore>`, `data-foggle-ignore`, or manual tracking on the call site. Never mark a shared `<Button>` or `<Form>` component, because that would suppress or duplicate tracking everywhere it is reused.
3. **Place ignore zones inside portal content:** portals escape DOM ancestors, so put `<FoggleIgnore>` inside the portal content itself rather than on an ancestor outside the portal.
4. **Keep post-dispatch outcomes tracked:** leave outcome triggers tracked unless the attempt is also tracked manually. A synchronous manual `track()` during the click or submit claims that DOM event; a manual call after that dispatch completes is a distinct outcome and should remain.
