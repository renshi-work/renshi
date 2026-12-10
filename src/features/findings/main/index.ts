/** The Findings feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionFindings, type FindingsHost, type NewFinding } from './session-findings'
export { findingsHandlers, type FindingsHandlersDeps } from './handlers'
export { registerFindingTools, type FindingToolsContext, type FindingsPage } from './tools'
export { resultsSection } from './agent-text'
export { summarize, type FindingsSessionMeta } from './report'
