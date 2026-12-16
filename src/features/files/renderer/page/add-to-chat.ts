import { useCallback } from 'react'
import { sessionChannel } from '@/commands/session-channel'
import type { Passage } from './types'

/** A passage as it goes in a message: quoted, then where it is ("docs/checkout.md:14"), an empty line to write on. */
export function passageText(path: string, { text, lines }: Passage): string {
  const quoted = text.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '').split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')
  const where = lines ? `${path}:${lines.from}${lines.to > lines.from ? `-${lines.to}` : ''}` : path
  return `${quoted}\n(${where})\n`
}

/** "Add to chat" over a selection: the passage goes at the end of the message being written in the chat on screen. `path`: as the agent can open it. */
export function useAddToChat(sessionId: string, path: string): (passage: Passage) => void {
  return useCallback((passage: Passage) => sessionChannel.post(sessionId, { kind: 'compose', text: passageText(path, passage), append: true }), [sessionId, path])
}
