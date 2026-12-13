/**
 * Where Send feedback was opened from (features/feedback; Sentry's `source` and `entry` tag, the `feedback_sent`
 * event's `entry`). Core, so the `send-feedback` command (shared/core/commands.ts) names it without the feature.
 */
export type FeedbackEntry = 'menu-bug' | 'menu-feedback' | 'sidebar' | 'palette-bug' | 'palette-feedback' | 'turn-error' | 'error-toast'

/** What a report is about, chosen in the form (Sentry's `kind` tag, to triage and alert on). */
export type FeedbackKind = 'bug' | 'idea'

/** The kind a report starts as: a bug when opened from a bug entry or an error, an idea otherwise. */
export function entryKind(entry: FeedbackEntry): FeedbackKind {
  return entry === 'menu-feedback' || entry === 'palette-feedback' || entry === 'sidebar' ? 'idea' : 'bug'
}

/** Looks like an email address (something@domain.tld): the form and the settings write check it the same way. */
export const looksLikeEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
