import {
  createWebAutoTracker,
  markManualInteractionForEvent,
  readActiveDispatchEvents,
  suppressActiveInteraction,
} from '../src/autoTrack.js'
import type { WebAutoTrackInteractionPayload } from '../src/autoTrack.js'

const recorded: WebAutoTrackInteractionPayload[] = []
const listenerCounts = { document: 0, window: 0 }
const state = { consent: true, generation: 0 }

function recordManual(name: string): void {
  suppressActiveInteraction()
  recorded.push({
    eventType: name,
    isEngagement: true,
    properties: { source: 'manual' },
    redacted: [],
  })
}

function mountTracker(owner = 'commerce/platform', consent = state.consent) {
  return createWebAutoTracker(
    {
      emitInteraction: (payload) => {
        recorded.push(payload)
      },
      emitEvent: () => undefined,
      readEventConsent: () => state.consent,
      readSessionIdentifier: () => 's_browser_test',
      readRedactedFields: () => [],
      readIdentityGeneration: () => state.generation,
      readRoute: () => location.pathname,
    },
    { autoTrack: true, owner, consent: () => consent && state.consent },
  )
}

const dedupKit = {
  mountTracker,
  markManualInteractionForEvent,
  recordManual,
  suppressActiveInteraction,
  readActiveDispatchEvents,
  listenerCounts,
  events: () => [...recorded],
  clear: () => {
    recorded.length = 0
  },
  setConsent: (granted: boolean) => {
    state.consent = granted
  },
}

declare global {
  interface Window {
    dedupKit: typeof dedupKit
  }
}

window.dedupKit = dedupKit
