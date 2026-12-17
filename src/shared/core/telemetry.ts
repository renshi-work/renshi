/**
 * Usage events the interface may send.
 */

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
