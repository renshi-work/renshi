import { mcp, useToolCall } from '@renshi/app'
import { mail } from '../calls'
import type { Place, ReviewStep } from '../types'

// `mcp.mail` in the pages: the tools of mcp/mail.ts, typed from the module.
declare module '@renshi/app-sdk' {
  interface AppMcpServers {
    mail: typeof import('../mcp/mail')
  }
}

/**
 * The page-only tools of Mail's MCP server (`mcp/mail.ts`, `visibility: ['app']`) the chat's pages press: never listed
 * to the agent, so the user's click is the approval. Their inputs, in one place.
 */
export const pageTools = {
  /** Skip, Save draft (`keep`), Archive (its Undo token), Revert the agent's last change, or reopen after Undo. */
  reviewStep: (set: string, thread: string, step: ReviewStep) => mcp.mail.review_step({ set, thread, step }),
  /** Send the draft of one conversation of a review, as it is saved now, if still at the `revision` the review shows. */
  sendReviewed: (set: string, thread: string, draft: string, revision: number) => mcp.mail.send_reviewed({ set, thread, draft, revision }),
  /** The user's answer to a pending action: Confirm (`true`) or Cancel. */
  confirmAction: (action: string, confirm: boolean) => mcp.mail.confirm_action({ action, confirm }),
  /** Undo of a done action. */
  undoAction: (action: string) => mcp.mail.undo_action({ action }),
  /** Undo of a reply of a review being sent: its draft back, open again. */
  undoSend: (set: string, thread: string) => mcp.mail.undo_send({ set, thread })
}

/**
 * The reads of a page shown in a chat: Mail's `readOnly` page tools (`page_*`), which such a page makes at once, where a
 * server.ts `call` waits for the user's press.
 */
export const pageReads = {
  set: (set: string) => mcp.mail.page_set({ set }),
  action: (action: string) => mcp.mail.page_action({ action }),
  draft: (draft: string) => mcp.mail.page_draft({ draft }),
  conversation: (thread: string, place: Place) => mcp.mail.page_conversation({ thread, place }),
  body: (message: number) => mcp.mail.page_body({ message }),
  mailboxes: () => mcp.mail.page_mailboxes({}),
  prefs: () => mcp.mail.page_prefs({}),
  /** A picture of a draft's text, by its `cid:` address, as a `data:` one ('' for any other). */
  picture: (draft: string, src: string) => mcp.mail.page_picture({ draft, src })
}

/** The same reads in Mail's own window: server.ts's calls, as they were. */
export const ownReads: typeof pageReads = {
  set: (set) => mail.agentSet(set),
  action: (action) => mail.agentAction(action),
  draft: async (draft) => (await mail.draftOf(draft)) ?? null,
  conversation: (thread, place) => mail.conversation(thread, place),
  body: (message) => mail.body(message),
  mailboxes: () => mail.accountsView(),
  prefs: () => mail.prefs(),
  picture: (draft, src) => mail.picture(draft, src)
}

/** Whether this page shows in a chat (a tool's call), where its reads are the page tools. */
export const useInChat = (): boolean => useToolCall() !== undefined

/** A page's reads: the page tools in a chat, server.ts's calls in Mail's own window. */
export const useReads = (): typeof pageReads => (useInChat() ? pageReads : ownReads)

/** An Undo token in what a tool or a call answered (`Done.undo`), if any. */
export function undoOf(result: unknown): string | undefined {
  return typeof result === 'object' && result !== null && typeof (result as { undo?: unknown }).undo === 'string' ? (result as { undo: string }).undo : undefined
}
