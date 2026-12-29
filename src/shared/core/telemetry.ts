/**
 * Usage events the interface may send, and what usage events about a chat say: who sent a message and with what
 * (`MessageOrigin`), and the chat's ids (`chatTelemetry`). Every event's properties: `telemetry-events.ts`.
 */
import type { ProviderId } from './agents'

/**
 * Usage events the interface sends (main's `track` checks them against `UI_EVENTS`, src/shared/telemetry.ts).
 * `returning`: the name step shown alone to an install onboarded before it was asked.
 */
export type UiEvent =
  | { event: 'onboarding_step_completed'; step: 'name' | 'computer' | 'project'; returning?: boolean }
  | { event: 'onboarding_setup_choice'; choice: 'start' | 'skip' }
  | { event: 'setup_blocked'; missing: 'git' | 'agent' | 'git_and_agent' }
  | { event: 'star_prompt'; action: 'star' | 'dismiss' }
  /** What the user did with what an app's writing help gave (SDK 1.6 `write`): never the text. */
  | { event: 'app_write_outcome'; outcome: 'accepted' | 'discarded' | 'retried' }
  /** Dictation in a chat's message box (features/dictation): how it started, on which kind of engine. Never the words. */
  | { event: 'dictation_started'; via: 'mic' | 'key'; engine: 'apple' | 'model' }
  /** How it ended; `sent`: Enter or Send while listening sent the message once the words landed. */
  | { event: 'dictation_finished'; outcome: 'landed' | 'no_speech' | 'cancelled' | 'failed'; sent: boolean }

/**
 * What in the app a person pressed to send a message (`message_sent`'s `sent_via`): the message box (a chat's, the new
 * session page's, its queue), a branch status button (Commit, Create PR…), an app's button starting a session, the
 * publish or include app dialog, onboarding's "Set up project". The renderer names one; main checks it.
 */
export const SENT_VIA = ['message_box', 'branch_button', 'app_button', 'share_dialog', 'setup_project_button'] as const
export type SentVia = (typeof SENT_VIA)[number]

/**
 * Who sent a message and with what (`message_sent`'s `by` and `sent_via`): a person, or Renshi for a routine's run,
 * where nothing was pressed (`none`; `routine_run.by` says who started the run). `via` unset: a caller that named none.
 */
export type MessageOrigin = { by: 'user'; via?: SentVia } | { by: 'routine'; via: 'none' }

/** A person's message sent with `via`, kept only when it is one of `SENT_VIA` (it comes from the renderer). */
export const userSent = (via: unknown): MessageOrigin => ({ by: 'user', via: SENT_VIA.includes(via as SentVia) ? (via as SentVia) : undefined })

/** A routine's run's message: Renshi sent it, nothing was pressed. */
export const ROUTINE_SENT: MessageOrigin = { by: 'routine', via: 'none' }

/**
 * What every usage event about a chat carries: the CLI it runs on and the random ids of its session and itself (they
 * name nothing on the user's computer; they let reports group a session's or a chat's events).
 */
export const chatTelemetry = (chat: { provider: ProviderId; sessionId: string; id: string }) => ({ cli: chat.provider, session_id: chat.sessionId, chat_id: chat.id })

/** What this build sends to the Renshi team (main's `telemetryScope`): each flag follows its sender. */
export interface TelemetryScope {
  /** Sentry. */
  crashReports: boolean
  /** PostHog. */
  usageData: boolean
}

/** The privacy policy the onboarding line and Settings → General link to. */
export const PRIVACY_POLICY_URL = 'https://renshi.work/legal/privacy-policy'

/**
 * What Renshi says on screen about the data it sends: `line` under the onboarding name step, `row` in Settings → General.
 * Null when this build sends nothing.
 */
export function telemetryNotice(scope: TelemetryScope): { line: string; row: string } | null {
  const parts = [scope.crashReports && 'crash reports', scope.usageData && 'usage data'].filter((part): part is string => !!part)
  if (!parts.length) return null
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  return { line: `Renshi sends ${list} to the Renshi team.`, row: `${list[0].toUpperCase()}${list.slice(1)}.` }
}
