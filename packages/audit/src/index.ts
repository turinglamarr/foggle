export { analyze, analyzeFromAggregates, DEFAULT_INFRA } from './analyze.js'
export type { AnalyzeOptions } from './analyze.js'
export { reduceEventsToAggregates } from './engagementAggregates.js'
export type {
  AggregateAuditInput,
  EngagementAggregates,
  PositionKindCounts,
  WidgetEngagementAggregate,
} from './engagementAggregates.js'
export { renderMarkdown } from './report.js'
export { createAgentPlan, renderAgentBrief } from './agent.js'
export type { AgentBriefOptions, AgentPlan } from './agent.js'
export { suggestWidgets } from './suggestions.js'
export type {
  Suggestion,
  SuggestionKind,
  SuggestionOptions,
  SuggestionPriority,
} from './suggestions.js'
export { matchAny, matchModule } from './match.js'
export type {
  AuditReport,
  EngagementPublication,
  EsbuildInput,
  EsbuildMetafile,
  EsbuildOutput,
  Verdict,
  WidgetMapping,
  WidgetReport,
  WithheldEngagement,
} from './types.js'
