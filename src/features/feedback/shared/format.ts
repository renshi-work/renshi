import type { FeedbackDiagnostics, FeedbackIncluded, RecentError } from './types'

/**
 * The words of each attachment, written once: main's attachments (`feedbackAttachments`) and the dialog's eyes and
 * Preview show the same text.
 */

export function systemText(d: FeedbackDiagnostics): string {
  const s = d.system
  return [`Renshi ${s.app}`, `${s.os} (${s.arch})`, `Language: ${s.locale}`].join('\n')
}

export function agentsText(d: FeedbackDiagnostics): string {
  return d.agents.length ? d.agents.map((a) => `${a.name}${a.version ? ` ${a.version}` : ''}`).join('\n') : 'No agent installed'
}

export function errorsText(errors: RecentError[]): string {
  if (!errors.length) return 'No errors'
  return errors.map((e) => `${new Date(e.at).toISOString()} ${e.source}${e.eventId ? ` [${e.eventId}]` : ''}\n${e.message}`).join('\n\n')
}

export function logLinesText(lines: string[]): string {
  return lines.length ? lines.join('\n') : 'Nothing logged'
}

/** `system.json`: the system and the agents, each only when its row is on; null with both off. */
export function systemJson(d: FeedbackDiagnostics, include: Pick<FeedbackIncluded, 'system' | 'agents'>): string | null {
  if (!include.system && !include.agents) return null
  return JSON.stringify({ ...(include.system ? d.system : {}), ...(include.agents ? { agents: d.agents } : {}) }, null, 2)
}

/** "Last 3 of 12 turns", "All 12 turns", "1 turn". */
export function turnsLabel(turns: number | 'all', total: number): string {
  if (turns === 'all' || turns >= total) return total === 1 ? 'The 1 turn' : `All ${total} turns`
  return `Last ${turns} of ${total} turn${total === 1 ? '' : 's'}`
}
