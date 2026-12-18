import { useSyncExternalStore } from 'react'
import type { FrameState, FrameToolCall } from '../../shared/frame'
import type { FramePort } from '../port'

/**
 * SDK 1.6 (docs/architecture/mail-next-plan.md, part C): what a page shown in a chat, for its app's own tool's call,
 * reads and does there. Outside a chat the parent answers `toolCall` with null and refuses the rest.
 */
export interface ChatPageLink {
  /** The call the page shows (`useToolCall`): undefined outside a chat, and until the parent answered. */
  useToolCall(): FrameToolCall | undefined
  /** `useToolCall`'s store: the first listener asks the parent for the call. */
  subscribeCall(listener: () => void): () => void
  currentCall(): FrameToolCall | undefined
  /** The user's message in that chat (`chat.send`): sent on the user's press in the page, else left as a draft. */
  send(text: string): Promise<void>
  /** What the page tells the agent with the next message (`chat.setContext`). */
  setContext(text: string): void
  /** The chat's agent is at work (`useChatWorking`). */
  useWorking(): boolean
}

/**
 * The frame's side: the call asked once, at the first `useToolCall`, then followed as the parent pushes it (its data
 * came, it failed); whether the agent works is in the pushed state.
 */
export function chatPageLink(port: FramePort, state: () => FrameState, subscribeState: (listener: () => void) => () => void): ChatPageLink {
  let call: FrameToolCall | undefined
  let asked = false
  const listeners = new Set<() => void>()
  const set = (next: FrameToolCall | undefined) => {
    call = next
    for (const l of [...listeners]) l()
  }
  port.on('toolCall', ({ call: next }) => {
    asked = true
    set(next)
  })
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    if (!asked) {
      asked = true
      port
        .ask('toolCall', {})
        .then((answer) => {
          // A push may have come first: it is newer.
          if (answer && !call) set(answer as FrameToolCall)
        })
        .catch(() => {})
    }
    return () => void listeners.delete(listener)
  }
  const current = () => call
  return {
    useToolCall: () => useSyncExternalStore(subscribe, current),
    subscribeCall: subscribe,
    currentCall: current,
    send: async (text: string) => void (await port.ask('chatMessage', { text })),
    setContext: (text: string) => port.tell('modelContext', { text }),
    useWorking: () => useSyncExternalStore(subscribeState, () => state().chatWorking === true)
  }
}
