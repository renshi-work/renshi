/**
 * The dev feedback widget in the renderer (see ../CLAUDE.md). Every use stays behind `import.meta.env.DEV`: then
 * production builds drop the calls, this module and the widget's chunk.
 */
export { reportScreen, type ReportedScreen } from './screen-context'

/** The widget itself, in its own chunk: `lazy(loadFeedbackWidget)` in main.tsx. */
export const loadFeedbackWidget = () => import('./FeedbackWidget').then((m) => ({ default: m.FeedbackWidget }))
