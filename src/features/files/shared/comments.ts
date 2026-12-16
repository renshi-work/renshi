/**
 * The user's comments on an open file: the types and the rules every process shares, whatever keeps the file (an agent
 * artifact, the project). What a comment belongs to is its owner's field (`ArtifactComment.artifactId`,
 * `ProjectFileComment.path`).
 */
import type { ChatId } from '../../../shared/core/ids'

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

/** What the renderer may change on a comment: its text, status, `outdated`, and where its passage or line is after an edit (an anchor of the same type). */
export type PageCommentPatch = Partial<Pick<PageComment, 'body' | 'status' | 'outdated'>> & {
  anchor?: Exclude<CommentAnchor, { type: 'file' }>
}

/** A comment as it went out with a message: the chip's own copy, for the agent's prompt and the card under the message. */
export type SentComment = Pick<PageComment, 'id' | 'anchor' | 'body' | 'replies'>

/**
 * The calls on a comment that exists, the same in every contract that has comments (`window.api.agentArtifacts`,
 * `window.api.projectFiles`), so one page drives any of them. Adding one names what it is on, so it is each contract's own.
 */
export interface PageCommentCalls {
  /** Edits a comment: its text, resolved or open again, outdated as the renderer found it, or where its passage now is. */
  updateComment(sessionId: string, commentId: string, patch: PageCommentPatch): Promise<void>
  /** The user's reply: it reopens the thread. */
  reply(sessionId: string, commentId: string, body: string): Promise<void>
  deleteComment(sessionId: string, commentId: string): Promise<void>
}

/** Saved but not sent yet. */
export const isPending = (c: Pick<PageComment, 'status'>) => c.status === 'open'

export const isUnresolved = (c: Pick<PageComment, 'status'>) => c.status !== 'resolved'

/**
 * What a comment points at, in one line: its passage, or "apply-promo.ts:14 · <the line>". `file`: the file of a folder it
 * is in. `name`: the open file's, where nothing else says which one it is; without either, "L14 · …".
 */
export function anchorLabel(c: { anchor: CommentAnchor; file?: string }, name = c.file?.split('/').pop()): string {
  const { anchor } = c
  switch (anchor.type) {
    case 'text':
      return oneLine(anchor.quote)
    case 'line':
      return `${name ? `${name}:` : 'L'}${anchor.line}${anchor.end && anchor.end > anchor.line ? `–${anchor.end}` : ''} · ${oneLine(anchor.text)}`
    case 'file':
      return c.file ? `Whole file · ${c.file}` : 'Whole document'
  }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
