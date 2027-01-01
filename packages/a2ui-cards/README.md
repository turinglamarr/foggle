# `@foggle/a2ui-cards`

Lit 3 custom elements for Foggle A2UI v1.0 analytics cards. The same elements mount in Lit, React, and Angular hosts with no per-framework wrappers, no MCP App iframe, and no Sunpeak MCP App Inspector.

Four chat-host cards ship as the Slice 1 v2 visual system:

- `<foggle-conformance-card>`
- `<foggle-highlights-card>`
- `<foggle-path-card>`
- `<foggle-entitlement-card>` (informational only; `upgradeUrl` is `https:`-only)
- `<foggle-property-approval-card>` (owner pending-property inbox)

Each card is a standalone chat card with its own outer frame. Cards accept `surfaceId`, `state`, `dataModel`, `upgradeUrl`, and `health`. Interactive buttons emit `foggle-action` with `{ bubbles: true, composed: true, detail: { surfaceId, actionId, payload } }`. Path follow-up buttons emit `actionId: "send_prompt"` so the host can drop that prompt straight into the open conversation. `<foggle-path-card>` also accepts `aiPrompt` (`ai-prompt`). The card sanitizes that string with `sanitizePrompt(aiPrompt, 1500)` and, when the result is defined, shows a single primary `Send to agent` button (`min-height: 48px`) in `populated` and `empty` states. In `empty` state `Send to agent` is the only primary CTA, and `Check local setup` becomes secondary. Loading shows a matching `48px` skeleton. A trusted click (`event.isTrusted` and, when present, `navigator.userActivation.isActive`) emits `actionId: "send_to_agent"` with only the focal fields read from `dataModel` (`projectIdentifier` or `projectId`, `selectedTimeWindow`, `targetEventName`, `targetSurfaceHierarchy`, optional `previousEventName`, `nextEventName`, `activeCardFilter`, `aggregates`). The `aiPrompt` text is never forwarded. Untrusted programmatic clicks emit nothing. The host bridge turns that action into `ui/message` with a fixed root-cause investigation message, plus a best-effort `ui/update-model-context` carrying a trimmed `SelectedCardContextSlice`. The button stays hidden when `aiPrompt` is omitted, empty, whitespace, oversized, or only control, bidi, zero-width, or BOM characters. Cards never embed a second chat input.

Array fields in `dataModel` keep product-web demo defaults only when the key is omitted. An explicit empty array (`kpis: []`, `items: []`, `steps: []`, `suggestedPrompts: []`, `heroVisual.legend: []`, `pending: []`) renders empty and does not fill `412`, `99%`, `~1 sec`, Landing/Pricing/Checkout/Completed, or the demo highlight rows and prompt pills. Empty arrays also skip the matching list containers and the default path drop-off insight. Loading on `<foggle-path-card>` draws placeholder rows only when `steps` is omitted. Loading pills follow the resolved `suggestedPrompts` list, so a neutral card with omitted prompts draws none. Loading on `<foggle-highlights-card>` draws placeholder rows only when `items` is omitted.

Styles use `--foggle-*` Obsidian Dark tokens, Light parity, and `@container foggle-card` breakpoints at `460px` and `320px`.

The package also keeps the A2UI v1.0 payload builder and validator for the four analytics cards plus the `foggle_members` confirmation card.

## Install in a host

```ts
import { registerFoggleA2uiElements, buildConformanceCard } from '@foggle/a2ui-cards'

registerFoggleA2uiElements()
const card = buildConformanceCard(result)
```

Mount a chat-host card:

```html
<foggle-conformance-card surface-id="foggle_conformance_acme" health="healthy"></foggle-conformance-card>
<foggle-path-card surface-id="foggle_path_acme" ai-prompt="Here is my product overview from Foggle. Suggest the single most useful fix."></foggle-path-card>
```

Or mount the generic A2UI surface and set `messages` to `card.messages`. Listen for `foggle-action` on chat-host cards and `a2ui-action` on the generic surface.

Harnesses that only show text should render `card.fallbackText`.

## Host CSP

Lit applies component CSS with `adoptedStyleSheets`, which a strict `style-src` policy allows. Do not inject A2UI styles as raw `<style>` tags. Funnel bars use SVG `rect` widths, never inline `style` attributes.

Recommended host policy:

```
default-src 'none';
script-src 'self';
style-src 'self';
img-src https:;
media-src https:;
connect-src https:;
base-uri 'none';
form-action 'none';
frame-ancestors 'none';
```

`style-src 'unsafe-inline'` is not required for these elements. If a host adds extra CSS as a `<style>` tag, that host must supply a nonce or hash.

Hosts set theme with `data-theme="dark" | "light"` and may override `--foggle-*` tokens on the card element.

## Security

Shadow DOM encapsulates style. It is not an XSS boundary. Every A2UI payload field is untrusted.

- Incoming messages are validated against the A2UI v1.0 agent-to-renderer schema before render.
- Unknown component types are rejected.
- Payload data never goes through `unsafeHTML`, `unsafeSVG`, `innerHTML`, or `insertAdjacentHTML`.
- Markdown uses a strict allowlist tokenizer. Raw HTML is stripped and never executed.
- `url`, `src`, and `href` accept `https:` only. `openUrl` also accepts `mailto:`. `javascript:`, `data:`, `vbscript:`, `blob:`, and plain `http:` are blocked.
- Entitlement `upgradeUrl` accepts only `https://foggle.turinglamarr.xyz` origin and falls back to `https://foggle.turinglamarr.xyz/pricing`. Arbitrary `https:` hosts, `http:`, `javascript:`, `data:`, and open redirects are rejected. There is no in-chat checkout.
- `openUrl` runs only after a trusted user activation (`event.isTrusted`) and is `rendererOnly`. A single trusted click opens the URL once.
- Style values must match an allowlist. Raw CSS strings are rejected. Image `fit` maps to CSS classes in `adoptedStyleSheets`, never inline `style` attributes.
- JSON parsing uses own-property checks. `__proto__`, `constructor`, and `prototype` keys are rejected on string and object inputs, including `updateDataModel` paths.
- Payloads are capped by byte size on both string and object inputs, plus message count, component count, tree depth, and string length.
- Surfaces fail closed when rendered nodes exceed 512 or a template list expands past 32 items.

## Dependency impact card

`<foggle-dependency-impact-card>` ships from a separate entry so the root bundle does not grow. Importing the entry registers the element.

```ts
import '@foggle/a2ui-cards/dependency-impact'
```

Assign the `dependency_impact` object to `card.dataModel`. Set `--foggle-card-border-color: transparent` and `--dependency-impact-card-specular-highlight: transparent` to embed it borderless.

## Dynamic surfaces

`<foggle-dynamic-surface>` and `validateDynamicA2uiSurface` ship from `@foggle/a2ui-cards/dynamic-surface`, so the root bundle does not grow.

```ts
import { renderDynamicA2uiSurface } from '@foggle/a2ui-cards/dynamic-surface'

renderDynamicA2uiSurface(mountTarget, dynamicSurface)
```

You can also assign the envelope to `element.dynamicSurface`. Invalid input shows the sanitized `fallbackMarkdown`. Valid surfaces with a safe `copyPromptText` get a "Send to agent" button. Because this subpath never dispatches events, a trusted click calls the `onSendToAgent` property with the `ui/message` text and the best-effort `ui/update-model-context` slice.

`src/security/dynamicSurfaceValidator.ts` is copied unchanged into the downstream server validator. When it or `fixtures/v2-shared-fixture.json` changes, update the pinned digests in both repositories.

## Package boundary

This package keeps `LoadMode` local to the Product Web preset types. `@foggle/core` stays domain-agnostic, and `pnpm pack:npm` stays free of Lit and UI dependencies.
