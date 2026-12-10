import { useState, type ReactNode } from 'react'
import { BotIcon, CheckIcon, EllipsisIcon, RotateCcwIcon, UserRoundIcon } from 'lucide-react'
import type { ArtifactComment, CommentReply } from '../shared'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { CommentField } from '@/components/CommentField'
import { CommentQuote } from '@/components/CommentQuote'
import { relativeTime } from '@/lib/time'
import { authorLabel } from './lib'
import { cn } from '@/lib/utils'

/**
 * One comment thread on an artifact, as shown in the margin (or in a popover on narrow pages): the
 * quoted passage, the comment, the replies, and Reply / Resolve. Without a `comment` it is the draft
 * being written (Esc discards it): its Add to chat button puts the artifact's chip in the chat on screen, its chevron
 * (or ⇧⌘↵) in another open chat or a new one (⌥⌘↵). The only status word is "Not sent" until it goes out with a message.
 * Draws no frame of its own: the margin and the popover do.
 */
export function ArtifactCommentThread({
  comment,
  quote,
  onSave,
  onCancel,
  onEdit,
  onDelete,
  onReply,
  onResolve,
  onReopen
}: {
  comment?: ArtifactComment
  /** The anchored text. */
  quote: string
  /** Draft: store it, for the next message of `chat` (nothing: the chat on screen; null: a new chat). */
  onSave?: (body: string, chat?: ChatId | null) => void
  onCancel?: () => void
  onEdit?: (body: string) => void
  onDelete?: () => void
  onReply?: (body: string) => void
  onResolve?: () => void
  onReopen?: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [replying, setReplying] = useState(false)

  if (!comment) {
    return (
      <div className="flex flex-col gap-2 p-3">
        <CommentQuote quote={quote} />
        <CommentField placeholder="Comment…" autoFocus chooseChat onSubmit={(body, chat) => onSave?.(body, chat)} onCancel={onCancel} />
      </div>
    )
  }

  const resolved = comment.status === 'resolved'
  const outdated = !!comment.outdated && !resolved

  return (
    <div className={cn('flex flex-col gap-2 p-3 text-xs', resolved && 'opacity-70')}>
      <div className="flex items-center gap-2">
        <CommentQuote quote={quote} struck={outdated} className="min-w-0 flex-1" />
        {comment.status === 'open' && <span className="shrink-0 text-xs text-muted-foreground">Not sent</span>}
        {resolved && <span className="shrink-0 text-xs text-muted-foreground">Resolved</span>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" className="-my-1 -mr-1.5" title="More" aria-label="More actions">
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}>Edit…</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Entry author="user" at={comment.createdAt}>
        {editing ? (
          <CommentField
            initial={comment.body}
            autoFocus
            submitLabel="Save"
            onSubmit={(body) => {
              onEdit?.(body)
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <p className="wrap-break-word whitespace-pre-wrap">{comment.body}</p>
        )}
      </Entry>
      {comment.replies.map((r) => (
        <Entry key={r.id} author={r.author} at={r.createdAt}>
          <p className="wrap-break-word whitespace-pre-wrap">{r.body}</p>
        </Entry>
      ))}
      {outdated && <p className="text-xs text-muted-foreground">The text is no longer in the document.</p>}

      {replying ? (
        <CommentField
          placeholder="Reply…"
          autoFocus
          submitLabel="Reply"
          onSubmit={(body) => {
            onReply?.(body)
            setReplying(false)
          }}
          onCancel={() => setReplying(false)}
        />
      ) : (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="xs" onClick={() => setReplying(true)}>
            Reply…
          </Button>
          {resolved ? (
            <Button variant="ghost" size="xs" className="ml-auto" onClick={onReopen}>
              <RotateCcwIcon data-icon="inline-start" />
              Reopen
            </Button>
          ) : (
            <Button variant="ghost" size="xs" className="ml-auto" onClick={onResolve}>
              <CheckIcon data-icon="inline-start" />
              Resolve
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function Entry({ author, at, children }: { author: CommentReply['author']; at: number; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full border',
          author === 'agent' ? 'border-agent/40 bg-agent/10 text-agent' : 'bg-muted text-muted-foreground'
        )}
        aria-hidden
      >
        {author === 'agent' ? <BotIcon className="size-3" /> : <UserRoundIcon className="size-3" />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">
          {authorLabel(author)} · {relativeTime(at)}
        </span>
        {children}
      </div>
    </div>
  )
}
