import type { TranscriptQuote } from '../shared'

/** The hover card of a reply's pill: the passage (its first lines, muted), then the comment. */
export function QuoteAttachmentDetails({ quote }: { quote: TranscriptQuote }) {
  return (
    <span className="flex w-72 flex-col gap-1.5 px-1 pb-0.5">
      <span className="line-clamp-3 border-l-2 border-warning/60 pl-2 wrap-break-word whitespace-pre-line text-muted-foreground">{quote.quote}</span>
      <span className="line-clamp-6 wrap-break-word whitespace-pre-line">{quote.comment}</span>
    </span>
  )
}
