/**
 * Where Send feedback was opened from (features/feedback; Sentry's `source` and `entry` tag, the `feedback_sent`
 * event's `entry`). Core, so the `send-feedback` command (shared/core/commands.ts) names it without the feature.
 */
export type FeedbackEntry = 'menu-bug' | 'menu-feedback' | 'sidebar' | 'palette' | 'turn-error' | 'error-toast'
