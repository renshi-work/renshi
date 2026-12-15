import { createContext, useContext } from 'react'
import type { VariableLink } from '@/settings/asked-variables'

/**
 * The chat's variables dialog, given by `ChatView`: a chip of an answer opens it on every variable of that answer
 * (`itemId`), any other chip of the chat (a subagent's report, `itemId` null) on its own. The chat holds it, not the
 * chip, which is drawn anew when a live note becomes the answer (what was typed would go), and stays mounted when
 * another chat is shown (the dialog would stay over it). Null outside a chat: a chip then opens its own variable alone.
 */
export interface AskVariables {
  open: (itemId: string | null, link: VariableLink) => void
}

export const AskVariablesContext = createContext<AskVariables | null>(null)

/** The transcript item a chip is in: an answer or a note of the chat's own agent. Null elsewhere (a subagent's report). */
export const AnswerItemContext = createContext<string | null>(null)

/** Opens the chat's dialog from one of its chips; null when the chip is not in a chat. */
export function useAskVariables(): ((link: VariableLink) => void) | null {
  const ask = useContext(AskVariablesContext)
  const itemId = useContext(AnswerItemContext)
  return ask && ((link) => ask.open(itemId, link))
}
