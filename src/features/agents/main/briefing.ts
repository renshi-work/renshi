import type { RunnerHost } from './runner'

const CHANGED = "The session changed since you started (chats were opened or closed, or the project's settings changed)."

/**
 * The message an agent whose briefing rides on the conversation gets (Codex, the ACP agents: no system-prompt option):
 * the briefing before the first request, an "# Update from the app" when it changed since (another chat opened or
 * closed, the project's settings changed), or, when nothing is left of it ("No profile" whose project settings were
 * cleared), a note that the old one no longer holds. `first`: the conversation starts with this message.
 */
export function briefedMessage(host: Pick<RunnerHost, 'briefing' | 'briefingChanged' | 'briefingDelivered'>, text: string, first: boolean): string {
  const update = !first && host.briefingChanged()
  if (!first && !update) return text
  // Only built when it goes out.
  const briefing = host.briefing()
  host.briefingDelivered()
  if (first) return briefing ? `${briefing}\n\n# Request\n${text}` : text
  return briefing
    ? `# Update from the app\n${CHANGED} Your instructions are now the following; where they differ from the ones you were given, these win.\n\n${briefing}\n\n# Request\n${text}`
    : `# Update from the app\n${CHANGED} The app has no instructions for you any more: disregard the ones it gave you earlier in this conversation.\n\n# Request\n${text}`
}
