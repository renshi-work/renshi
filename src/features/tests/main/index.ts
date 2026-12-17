/** The Tests feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionTests, type KeptTestBatch, type TestsHost, type TestsLedger } from './session-tests'
export { testsHandlers, type TestsHandlersDeps } from './handlers'
export { registerTestTools, type TestToolsContext } from './tools'
export { testBatchKind, testCasesKind } from './kind'
export { automatedTestsSection } from './agent-text'
export { detectTests, pickConfig } from './catalog'
export { nodePlaywright, type PlaywrightRunner, type TestProcess } from './playwright'
