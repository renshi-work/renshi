import { randomUUID } from 'node:crypto'
import type { ChatId } from '../../../shared/core/ids'
import type { PageComment, PageCommentPatch, SentComment } from '../shared'

/** Where the comments are kept: the session file's own array. */
export interface CommentThreadsHost<C extends PageComment> {
  /** As they are now, oldest first. */
  list(): C[]
  /** Puts another array in their place (a deletion). */
  replace(comments: C[]): void
  /** Something changed: save and tell the renderer. */
  changed(): void
}

/** What the owner gives: what the comment is on (`artifactId`, `path`…). */
type Owned<C extends PageComment> = Omit<C, keyof PageComment>

/**
 * The life of the user's comments on files, the same whatever keeps the file: open (not sent) → sent with a message →
 * resolved, by the user only. The agent replies; a reply from the user opens the thread again, so it goes out with the
 * next message. The agent artifacts and the project files each keep their own list behind it.
 */
export class CommentThreads<C extends PageComment> {
  constructor(private host: CommentThreadsHost<C>) {}

  /** Whether `id` is one of these (the agent's tools look in several lists). */
  has(id: string): boolean {
    return this.host.list().some((c) => c.id === id)
  }

  add(on: Owned<C>, { anchor, body }: Pick<PageComment, 'anchor' | 'body'>): C {
    const text = body.trim()
    if (!text) throw new Error('The comment is empty.')
    const comment = { id: shortId(), ...on, anchor, body: text, createdAt: Date.now(), status: 'open', replies: [] } satisfies PageComment as unknown as C
    this.host.list().push(comment)
    this.host.changed()
    return comment
  }

  update(id: string, patch: PageCommentPatch) {
    const comment = this.find(id)
    // An edit in the page moved the passage or the line: the thread stays on it, whatever it now says.
    if (patch.anchor && patch.anchor.type === comment.anchor.type && (patch.anchor.type === 'text' ? patch.anchor.quote : patch.anchor.text)) comment.anchor = patch.anchor
    if (patch.body !== undefined) comment.body = patch.body.trim() || comment.body
    if (patch.outdated !== undefined) comment.outdated = patch.outdated || undefined
    if (patch.status && patch.status !== comment.status) {
      const resolved = patch.status === 'resolved'
      comment.status = patch.status
      comment.resolvedBy = resolved ? 'user' : undefined
      comment.resolvedAt = resolved ? Date.now() : undefined
    }
    this.host.changed()
  }

  /** A reply from the user reopens the thread: it goes to the agent with the next message. */
  reply(id: string, body: string, author: 'user' | 'agent') {
    const comment = this.find(id)
    const text = body.trim()
    if (!text) throw new Error('The reply is empty.')
    comment.replies.push({ id: shortId(), author, body: text, createdAt: Date.now() })
    if (author === 'user') {
      comment.status = 'open'
      comment.resolvedBy = undefined
      comment.resolvedAt = undefined
    }
    this.host.changed()
  }

  delete(id: string) {
    this.host.replace(this.host.list().filter((c) => c.id !== id))
    this.host.changed()
  }

  /** The ones of `mine` not sent yet, now marked sent in that chat. */
  takeOpen(mine: (comment: C) => boolean, chatId: ChatId): C[] {
    const open = this.host.list().filter((c) => c.status === 'open' && mine(c))
    for (const c of open) {
      c.status = 'sent'
      c.sentIn = chatId
    }
    if (open.length) this.host.changed()
    return open
  }

  private find(id: string): C {
    const comment = this.host.list().find((c) => c.id === id)
    if (!comment) throw new Error(`No comment ${id}.`)
    return comment
  }
}

/** A comment as a message takes it: later edits and replies leave the message as it went. */
export const sentComment = ({ id, anchor, body, replies }: PageComment): SentComment => ({ id, anchor, body, replies: [...replies] })

/** Short ids the agent can quote back ("c-3f9a2b1c"). */
const shortId = () => `c-${randomUUID().slice(0, 8)}`
