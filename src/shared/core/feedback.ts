/**
 * Where Send feedback was opened from (features/feedback; Sentry's `source` and `entry` tag, the `feedback_sent`
 * event's `entry`). Core, not the feature's: the `send-feedback` command (shared/core/commands.ts) carries it, and
 * importing features/feedback/shared there closes an import cycle between features (architecture.test.ts).
 */
export type FeedbackEntry = 'menu-bug' | 'menu-feedback' | 'sidebar' | 'palette-bug' | 'palette-feedback' | 'turn-error' | 'error-toast'
