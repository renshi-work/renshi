import { mcp } from '@renshi/app'
import type { ReviewStep } from '../types'

/**
 * The page-only tools of Mail's MCP server (`mcp/mail.ts`, `visibility: ['app']`) the chat's pages press: never listed
 * to the agent, so the user's click is the approval. Their inputs, in one place.
 */
export const pageTools = {
  /** Skip, Save draft (`keep`), Archive, or Revert the agent's last change, for one conversation of a review. */
  reviewStep: (set: string, thread: string, step: ReviewStep): Promise<unknown> => mcp.mail.review_step({ set, thread, step }),
  /** Send the draft of one conversation of a review, as it is saved now. */
  sendReviewed: (set: string, thread: string, draft: string): Promise<unknown> => mcp.mail.send_reviewed({ set, thread, draft }),
  /** The user's answer to a pending action: Confirm (`true`) or Cancel. */
  confirmAction: (action: string, confirm: boolean): Promise<unknown> => mcp.mail.confirm_action({ action, confirm }),
  /** Undo of a done action. */
  undoAction: (action: string): Promise<unknown> => mcp.mail.undo_action({ action })
}

/** An Undo token in what a tool or a call answered (`Done.undo`), if any. */
export function undoOf(result: unknown): string | undefined {
  return typeof result === 'object' && result !== null && typeof (result as { undo?: unknown }).undo === 'string' ? (result as { undo: string }).undo : undefined
}
