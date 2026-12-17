import type { ChatId } from '../../../shared/core/ids'
import type { Handlers } from '../../../shared/ipc-contract'
import type { InteractiveResultsCalls, OpenedCall } from '../shared'
import type { ChatResults } from './chat-results'
import type { ResultPages } from './pages'

/** SDK 1.6: what an app's page in a chat may send (`chat.send`) and tell the agent (`chat.setContext`), at most. */
export const PAGE_MESSAGE_MAX = 4_000
export const PAGE_CONTEXT_MAX = 2_000

/** What the IPC handlers need from the app. */
export interface ResultsHandlersHost {
  /**
   * An open chat's results and its session (throws when it is not open). SDK 1.6, for an app's page in it: `send` the
   * user's message from the page of `callId`, `context` what the page tells the agent (each refuses a call no app's).
   */
  chat(chatId: ChatId): {
    sessionId: string
    results: ChatResults
    send?(callId: string, text: string): Promise<void>
    context?(callId: string, text: string): Promise<void>
  }
  pages: ResultPages
}

/** Main's side of `window.api.interactiveResults`. */
export function resultsHandlers({ chat, pages }: ResultsHandlersHost): Handlers<InteractiveResultsCalls> {
  return {
    async open({ chatId, callId }): Promise<OpenedCall> {
      const { sessionId, results } = chat(chatId)
      const own = await results.call(callId)
      if (own?.app) {
        // SDK 1.6: an app's own tool's call: the app's frame shows it, nothing to register.
        const ended = own.result !== undefined
        return {
          app: own.app,
          server: own.server,
          input: own.input,
          ...(own.data !== undefined && { data: own.data }),
          ...(ended && { ended: true as const }),
          ...(own.result?.isError && { failed: true as const }),
          ...(own.height && { height: own.height })
        }
      }
      const saved = await results.load(callId)
      if (!saved) return { failed: 'missing' }
      if (saved.expired) return { failed: 'expired' }
      const made = pages.register({ owner: { sessionId, chatId, server: saved.server }, html: saved.html, csp: saved.csp, reopened: results.reopening(callId) })
      if ('failed' in made) return made
      return {
        page: made.page,
        server: saved.server,
        input: saved.input,
        ...(saved.result && { result: saved.result }),
        ...(saved.height && { height: saved.height }),
        tools: await results.tools(saved.server)
      }
    },
    async result({ chatId, callId }) {
      return (await chat(chatId).results.call(callId))?.result ?? null
    },
    close: (url) => pages.revoke(url),
    height({ chatId, callId, height }) {
      void chat(chatId).results.saveHeight(callId, height)
    },
    callTool: ({ chatId, callId, name, arguments: args }) => chat(chatId).results.callTool(callId, name, args),
    readResource: ({ chatId, callId, uri }) => chat(chatId).results.readResource(callId, uri),
    failed({ chatId, callId, reason }) {
      void chat(chatId).results.failed(callId, reason)
    },
    async send({ chatId, callId, text }) {
      const words = text.trim()
      if (!words || words.length > PAGE_MESSAGE_MAX) throw new Error(`A page's message is 1 to ${PAGE_MESSAGE_MAX} characters.`)
      const found = chat(chatId)
      if (!found.send) throw new Error('This chat takes no message from a page.')
      await found.send(callId, words)
    },
    async context({ chatId, callId, text }) {
      if (typeof text !== 'string' || text.length > PAGE_CONTEXT_MAX) throw new Error(`What a page tells the agent is at most ${PAGE_CONTEXT_MAX} characters.`)
      const found = chat(chatId)
      if (!found.context) throw new Error('This chat takes nothing from a page.')
      await found.context(callId, text)
    }
  }
}
