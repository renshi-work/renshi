import { createContext, useContext } from 'react'
import type { VariableLink } from '@/settings/asked-variables'

/**
 * The chat's variables dialog, given by `ChatView`: a chip of an answer opens it on every variable of that answer. The
 * chat holds it, not the chip, which is drawn anew when a live note becomes the answer (what was typed would go).
 * Null outside a chat: a chip then opens its own variable alone.
 */
export interface AskVariables {
  open: (itemId: string, link: VariableLink) => void
}

export const AskVariablesContext = createContext<AskVariables | null>(null)

/** The transcript item a chip is in: an answer or a note of the chat's own agent. Null elsewhere (a subagent's report). */
export const AnswerItemContext = createContext<string | null>(null)

/** Opens the answer's variables from one of its chips; null when the chip is not in an answer of a chat. */
export function useAskVariables(): ((link: VariableLink) => void) | null {
  const ask = useContext(AskVariablesContext)
  const itemId = useContext(AnswerItemContext)
  return ask && itemId ? (link) => ask.open(itemId, link) : null
}
