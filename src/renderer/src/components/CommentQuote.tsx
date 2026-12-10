import { cn } from '@/lib/utils'

/** The passage a comment is on, after a bar: one line, or its first `lines` lines (2, 3 or 4). */
export function CommentQuote({ quote, struck, lines, className }: { quote: string; struck?: boolean; lines?: 2 | 3 | 4; className?: string }) {
  return (
    <span
      className={cn(
        'border-l-2 border-warning/60 pl-2 text-xs text-muted-foreground',
        lines ? 'whitespace-pre-line wrap-break-word' : 'truncate',
        lines === 2 && 'line-clamp-2',
        lines === 3 && 'line-clamp-3',
        lines === 4 && 'line-clamp-4',
        struck && 'line-through',
        className
      )}
      title={lines ? undefined : quote}
    >
      {quote}
    </span>
  )
}
