/**
 * Compatibility re-exports of the framework-agnostic web autoTrack engine.
 */
export {
  PASSIVE_EVENTS,
  classifyDwellDurationBucket,
  classifyScrollDepthBucket,
  createWebAutoTracker,
  describeCoarseEnvironment,
  describeEnvironment,
  describeInteraction,
  describeInteractionWithRedaction,
  describeWidget,
  isEngagementEvent,
  isIgnoredElement,
  isMaskedElement,
  isNativeActivation,
  markManualInteractionForEvent,
  networkAutoTrackKey,
  resolveAutoTrack,
  startNetworkAutoTrack,
  stripQuery,
} from '@foggle/web'

export type {
  AutoTrackDwellOptions,
  AutoTrackEnvironmentOptions,
  AutoTrackInteractionDetailOptions,
  AutoTrackNavigationOptions,
  AutoTrackOptions,
  AutoTrackRuntimeErrorOptions,
  DescribedInteractionResult,
  DwellDurationBucket,
  EnvironmentInput,
  InteractionTarget,
  ResolvedAutoTrack,
  ScrollDepthBucket,
  WebAutoTrackConfiguration,
  WebAutoTrackInteractionPayload,
  WebAutoTrackRuntime,
  WebAutoTracker,
  WidgetDescriptorInput,
} from '@foggle/web'
