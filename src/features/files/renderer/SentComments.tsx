import { useState, type ReactNode } from 'react'
import { MessageSquareTextIcon } from 'lucide-react'
import { anchorLabel, type SentComment } from '../shared'

const SHOWN = 3

const ROW = 'border-t text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset'

/**
 * With a sent message: the comments that went out with an artifact or a project file, as a card that stands for it. Its icon, title and
 * count on top, then each comment: its passage highlighted as in the document (two lines at most) and the user's words,
 * never cut. Past three they fold. Clicking a comment opens the file.
 */
export function SentComments({
  icon,
  title,
  comments,
  onOpen
}: {
  /** The file's own, `size-3.5 shrink-0 text-muted-foreground`. */
  icon: ReactNode
  title: string
  /** `file`: the file of a folder it is on. */
  comments: (SentComment & { file?: string })[]
  onOpen: () => void
}) {
  const [all, setAll] = useState(false)
  const total = comments.length
  if (!total) return null
  const shown = all ? comments : comments.slice(0, SHOWN)
  return (
    <div className="flex w-fit max-w-4/5 min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground">
      <div className="flex min-w-0 items-center gap-1.5 px-3 py-2 text-xs font-medium">
        {icon}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="flex shrink-0 items-center gap-1 pl-1 font-normal text-muted-foreground" aria-label={`${total} comment${total === 1 ? '' : 's'}`}>
          <MessageSquareTextIcon className="size-3" />
          {total}
        </span>
      </div>
      {shown.map((c) => {
        // The header already names the file: a comment on all of it has no passage to show.
        const passage = c.anchor.type === 'file' && !c.file ? null : anchorLabel(c)
        return (
          <button
            key={c.id}
            type="button"
            onClick={onOpen}
            aria-label={`Comment on ${title}: ${passage ? `${passage}. ` : ''}${c.body}`}
            className={`${ROW} flex min-w-0 flex-col gap-1 px-3 py-2.5`}
          >
            {passage && (
              <span className="line-clamp-2 text-xs/5 wrap-anywhere text-foreground/70">
                <mark className="comment-highlight text-inherit">{passage}</mark>
              </span>
            )}
            <span className="text-sm wrap-anywhere whitespace-pre-wrap">{c.body}</span>
          </button>
        )
      })}
      {total > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className={`${ROW} px-3 py-1.5 text-xs font-medium text-muted-foreground`}>
          {all ? 'Show fewer' : `Show all ${total}`}
        </button>
      )}
    </div>
  )
}
