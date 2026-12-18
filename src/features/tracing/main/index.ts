/** The Tracing feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { tracingDestination, tracingProject, tracingSet } from './settings'
export { MAX_VALUE, cutValue, genAiMessage } from './gen-ai'
export { redactSecrets } from './redact'
export { startTurnTrace, type SpanAttributes, type SpanSink, type TracedItem, type TurnContext, type TurnTrace } from './turn-trace'
export { createTracing, type TracedTurn, type TurnBegin, type TurnTracer, type Tracing, type TracingHost, type TracingSecrets } from './service'
export { tracingHandlers } from './handlers'
export { quitFlush, type QuitEvent } from './quit'
