/**
 * The OpenTelemetry GenAI shape both traces share: the user's own (`turn-trace.ts`) and Sentry feedback's
 * (`feedback/main/chat-trace.ts`), so a turn looks the same in both.
 */

/** The longest text one attribute carries. */
export const MAX_VALUE = 8000

/** `text` cut to `MAX_VALUE` characters, saying how long it was. */
export function cutValue(text: string): string {
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}… (cut, ${text.length} characters)` : text
}

/** One `gen_ai.*.messages` entry: its text (when any) as a part, then `extra` parts (tool calls). */
export const genAiMessage = (role: 'user' | 'assistant', content: string, extra: object[] = []) => ({ role, parts: [...(content ? [{ type: 'text', content }] : []), ...extra] })
