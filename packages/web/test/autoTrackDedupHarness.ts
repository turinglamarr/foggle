import { createWebAutoTracker, markManualInteractionForEvent } from '../src/autoTrack.js'
import type { WebAutoTrackInteractionPayload } from '../src/autoTrack.js'

const recorded: WebAutoTrackInteractionPayload[] = []
const state = { consent: true, generation: 0 }

function mountTracker(owner = 'commerce/platform') {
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
    { autoTrack: true, owner, consent: () => state.consent },
  )
}

const dedupKit = {
  mountTracker,
  markManualInteractionForEvent,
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
