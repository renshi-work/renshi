import { useMemo, useState } from 'react'
import type { TranscriptQuote } from '../../../../features/quotes/shared'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { QuoteCommentForm } from '@/chat/transcript/QuoteCommentForm'

/**
 * Editing the comment of a reply still to be sent, beside its pill (in the message box or a queued message).
 * Save (⌘↵) or a click elsewhere keeps the new comment, as a field would; Esc or Cancel drops it. While the chat is
 * not on screen (`hidden`) it is put away with what was written, and comes back with the chat. Mounted while a reply
 * is edited, with that reply's id as its key.
 */
export function QuoteEditPopover({
  quote,
  pill,
  hidden,
  onSave,
  onClose
}: {
  quote: TranscriptQuote
  /** Its pill when the editing started. */
  pill: HTMLElement
  hidden?: boolean
  onSave: (comment: string) => void
  onClose: () => void
}) {
  /** What is written so far. */
  const [draft, setDraft] = useState(quote.comment)
  const id = quote.id
  const anchor = useMemo(
    () => ({
      current: {
        // The field holding the pill may have drawn it again (a queued message's editor closes when the focus leaves it).
        getBoundingClientRect: () =>
          (pill.isConnected ? pill : (document.querySelector(`[data-artifact-pill="${CSS.escape(id)}"]`) ?? pill)).getBoundingClientRect()
      }
    }),
    [pill, id]
  )
  const keep = () => {
    const text = draft.trim()
    if (text && text !== quote.comment) onSave(text)
    else onClose()
  }

  return (
    <Popover open={!hidden} onOpenChange={(open) => !open && keep()}>
      <PopoverAnchor virtualRef={anchor} className="hidden" />
      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        updatePositionStrategy="always"
        padding="none"
        className="w-80"
        onCloseAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
          onClose()
        }}
      >
        <QuoteCommentForm
          quote={quote.quote}
          initial={draft}
          submitLabel="Save"
          onChange={setDraft}
          onSubmit={onSave}
          onCancel={onClose}
        />
      </PopoverContent>
    </Popover>
  )
}
