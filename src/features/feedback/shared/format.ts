import type { FeedbackDiagnostics, RecentError } from './types'

/**
 * The words of what is sent, written once: main's attachments and tags (`feedbackAttachments`, `agentTags`) and the
 * dialog's eyes and Preview show the same text.
 */

/** "Claude Code 2.1.3, Codex 0.177.1", or null without any. */
export function agentsLine(d: FeedbackDiagnostics): string | null {
  return d.agents.length ? d.agents.map((a) => `${a.name}${a.version ? ` ${a.version}` : ''}`).join(', ') : null
}

/**
 * Everything Sentry receives with any report, whatever is ticked (its SDK's contexts, telemetry/index.ts's tags and
 * user): Preview's "Always sent". `name` is `Settings.userName`.
 */
export function alwaysSentText(d: FeedbackDiagnostics, name: string | undefined): string {
  return [
    `Renshi ${d.system.app}`,
    `${d.system.os} (${d.system.arch}), language ${d.system.locale}`,
    'The device: processor, memory, screen size and graphics card',
    'Electron, Chrome and Node versions',
    `Installed agents: ${agentsLine(d) ?? 'none'}`,
    name ? `Your name: ${name} (Settings → General)` : 'No name (Settings → General)',
    'A random id for this install',
    'Where you opened this form from'
  ].join('\n')
}

/** Sentry tags for the installed agents: `agent.claude-code: 2.1.3`, to search and filter by. */
export function agentTags(d: FeedbackDiagnostics): Record<string, string> {
  return Object.fromEntries(d.agents.map((a) => [`agent.${a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, a.version ?? 'installed']))
}

/** "Logs"'s one line: "App logs (120), Errors (2). Folder names are hidden." */
export function activityLine(d: FeedbackDiagnostics): string {
  return `App logs (${d.log.length}), Errors (${d.errors.length}). Folder names are hidden.`
}

export function errorsText(errors: RecentError[]): string {
  if (!errors.length) return 'No errors'
  return errors.map((e) => `${new Date(e.at).toISOString()} ${e.source}${e.eventId ? ` [${e.eventId}]` : ''}\n${e.message}`).join('\n\n')
}

export function logLinesText(lines: string[]): string {
  return lines.length ? lines.join('\n') : 'Nothing logged'
}

/** What "Conversation" sends besides `chat.md` (main's `chatTrace`): said under the turns wherever they are shown. */
export const chatTraceNote = 'Also sent as a trace, with what each tool call received and returned (folder names hidden, long ones cut).'

/** "Last 3 of 12 messages", "All 12 messages", "The 1 message" (one per message the user sent, with what followed). */
export function turnsLabel(turns: number | 'all', total: number): string {
  if (turns === 'all' || turns >= total) return total === 1 ? 'The 1 message' : `All ${total} messages`
  return `Last ${turns} of ${total} message${total === 1 ? '' : 's'}`
}
