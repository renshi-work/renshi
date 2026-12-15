import type { ChatId } from '../../../shared/core/ids'

/**
 * The user's comments on an open file, as its page shows them (../renderer/page): agent-artifacts keeps those on its
 * artifacts (`ArtifactComment`), any other tab its own.
 */

/** What a comment points at: a passage of a markdown file, a line of another text file, or a whole file. */
export type CommentAnchor =
  /** The quoted text as rendered (no markdown syntax), with up to 32 characters around it to find it again. */
  | { type: 'text'; quote: string; prefix: string; suffix: string }
  /**
   * 1-based line, with its text to find it again after edits. Several lines: `end`, the last one, `text` holding them
   * all. `column` (from 0) when only a part of the line was selected: `text` is then that part.
   */
  | { type: 'line'; line: number; text: string; end?: number; column?: number }
  | { type: 'file' }

export interface CommentReply {
  id: string
  author: 'user' | 'agent'
  body: string
  createdAt: number
}

/** open: saved, not sent yet; sent: went out with a message; resolved: done (by either side). */
export type CommentStatus = 'open' | 'sent' | 'resolved'

/** The user's comment on an open file, whatever tab it is open in: what the file page shows and edits. */
export interface PageComment {
  id: string
  anchor: CommentAnchor
  body: string
  createdAt: number
  status: CommentStatus
  /** The anchored text or line is no longer in the file (reported by the renderer). */
  outdated?: boolean
  replies: CommentReply[]
  /** Older comments may say 'agent': the agent could resolve them before it was limited to replying. */
  resolvedBy?: 'user' | 'agent'
  resolvedAt?: number
  /** The chat it went to. */
  sentIn?: ChatId
}

/** What the renderer may change on a comment: its text, status, `outdated`, and where its passage is after an edit (an anchor of the same type). */
export type PageCommentPatch = Partial<Pick<PageComment, 'body' | 'status' | 'outdated' | 'anchor'>>
