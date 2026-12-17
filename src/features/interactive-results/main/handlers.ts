import type { ChatId } from '../../../shared/core/ids'
import type { Handlers } from '../../../shared/ipc-contract'
import type { InteractiveResultsCalls, OpenedCall } from '../shared'
import type { ChatResults } from './chat-results'
import type { ResultPages } from './pages'

/** What the IPC handlers need from the app. */
export interface ResultsHandlersHost {
  /** An open chat's results and its session (throws when it is not open). */
  chat(chatId: ChatId): { sessionId: string; results: ChatResults }
  pages: ResultPages
}

/** Main's side of `window.api.interactiveResults`. */
export function resultsHandlers({ chat, pages }: ResultsHandlersHost): Handlers<InteractiveResultsCalls> {
  return {
    async open({ chatId, callId }): Promise<OpenedCall> {
      const { sessionId, results } = chat(chatId)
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
    }
  }
}
