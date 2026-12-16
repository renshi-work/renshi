import type { RunnerHost } from './runner'

/**
 * The message an agent without a system-prompt option gets (Codex, the ACP agents): the conversation's first (`first`)
 * starts with the briefing, any other goes as it is. The runner says when it arrived (`RunnerHost.briefingDelivered`).
 */
export function briefedMessage(host: Pick<RunnerHost, 'briefing'>, text: string, first: boolean): string {
  // Only built when it goes out.
  const briefing = first ? host.briefing() : ''
  return briefing ? `${briefing}\n\n# Request\n${text}` : text
}
