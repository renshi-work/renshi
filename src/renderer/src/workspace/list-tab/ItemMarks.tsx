import { MessageSquareTextIcon, PaperclipIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The trailing marks of a row of ItemTree or a pill of ItemStrip: unresolved comments, the
 * paperclip while it goes out with the next message, and the agent's dot (writing / changed since
 * the user looked). Nothing when there is none.
 */
export function ItemMarks({ comments = 0, attached, dot }: { comments?: number; attached?: boolean; dot?: 'writing' | 'unread' | null }) {
  return (
    <>
      {comments > 0 && (
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-normal text-muted-foreground tabular-nums">
          <MessageSquareTextIcon aria-hidden className="size-3" />
          {comments}
          <span className="sr-only"> unresolved comment{comments === 1 ? '' : 's'}</span>
        </span>
      )}
      {attached && <PaperclipIcon role="img" aria-label="Attached" className="size-3 shrink-0" />}
      {dot && (
        <span
          role="img"
          className={cn('size-1.5 shrink-0 rounded-full bg-agent', dot === 'writing' && 'animate-pulse')}
          aria-label={dot === 'writing' ? 'The agent is writing' : 'Changed since you looked'}
        />
      )}
    </>
  )
}
