import type { ChatShare, FeedbackDiagnostics, RecentError } from './types'

/**
 * The words of what is sent, written once: main's attachments and tags (`feedbackAttachments`, `agentTags`) and the
 * dialog's eyes and Preview show the same text.
 */

/** "Claude Code 2.1.3, Codex 0.177.1", or null without any. */
export function agentsLine(d: FeedbackDiagnostics): string | null {
  return d.agents.length ? d.agents.map((a) => `${a.name}${a.version ? ` ${a.version}` : ''}`).join(', ') : null
}

/**
 * Everything Sentry receives with any report, whatever is in it (its SDK's contexts, telemetry/index.ts's tags and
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

/** "Logs" holds something to send: the app log or an error (an empty one is neither shown nor sent). */
export function hasLogs(d: FeedbackDiagnostics): boolean {
  return d.log.length > 0 || d.errors.length > 0
}

export function errorsText(errors: RecentError[]): string {
  if (!errors.length) return 'No errors'
  return errors.map((e) => `${new Date(e.at).toISOString()} ${e.source}${e.eventId ? ` [${e.eventId}]` : ''}\n${e.message}`).join('\n\n')
}

export function logLinesText(lines: string[]): string {
  return lines.length ? lines.join('\n') : 'Nothing logged'
}

/** What "Conversation" sends besides `chat.md` (main's `chatTrace`): the heading of the tool calls shown under the turns. */
export const chatTraceNote = 'What the agent did at each step, with what it sent and what came back (folder names hidden, long results shortened)'

/** "Last 3 of 12 messages", "All 12 messages", "The 1 message" (one per message the user sent, with what followed). */
export function turnsLabel(turns: ChatShare, total: number): string {
  if (turns === 'all' || turns >= total) return total === 1 ? 'The 1 message' : `All ${total} messages`
  return `Last ${turns} of ${total} message${total === 1 ? '' : 's'}`
}
