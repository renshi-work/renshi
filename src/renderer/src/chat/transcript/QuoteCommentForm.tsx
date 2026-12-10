import { CommentField } from '@/components/CommentField'
import { CommentQuote } from '@/components/CommentQuote'

/**
 * The comment on a passage of the chat (a reply, `TranscriptQuote`): the passage, then the field. The same form
 * writes a new reply ("Add to message") and edits one still in the composer ("Save"). A comment is required.
 */
export function QuoteCommentForm({
  quote,
  initial,
  submitLabel = 'Add to message',
  onChange,
  onSubmit,
  onCancel
}: {
  quote: string
  initial?: string
  submitLabel?: string
  /** Each change of the comment, so that what was written is kept when the form closes another way. */
  onChange?: (comment: string) => void
  onSubmit: (comment: string) => void
  onCancel: () => void
}) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <CommentQuote quote={quote} lines={3} />
      <CommentField
        initial={initial}
        placeholder="Comment…"
        autoFocus
        submitLabel={submitLabel}
        onChange={onChange}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </div>
  )
}
