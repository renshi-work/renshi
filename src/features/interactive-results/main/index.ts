/** Interactive results in main: what the rest of main may use (see ../CLAUDE.md). */
export { ResultPages, resultFrameKind, type PageSource, type Registered } from './pages'
export { serveResultPages, watchResultPages } from './electron'
export { ResultStore } from './store'
export { ChatResults, type ChatResultsHost } from './chat-results'
export { resultsHandlers, type ResultsHandlersHost } from './handlers'
