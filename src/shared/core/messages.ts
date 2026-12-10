import type { MessagePart } from './transcript'

export { appItemTitle } from './app-items'

/** The words of a message, its attachment pills left out ("compare  with " → "compare with"). */
export function messageWords(parts: MessagePart[]): string {
  return parts
    .map((p) => ('text' in p ? p.text : ' '))
    .join('')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

/** True when the parts carry an attachment (the message is stored with them). */
export const hasInlineAttachments = (parts: MessagePart[]) => parts.some((p) => !('text' in p))
