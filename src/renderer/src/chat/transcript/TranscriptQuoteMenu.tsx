import { useEffect, useMemo, useState } from 'react'
import { TextQuoteIcon } from 'lucide-react'
import { normaliseQuote } from '../../../../features/quotes/shared'
import { COMMENT_SELECTION_KEYS } from '../../../../shared/core/shortcuts'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { QuoteCommentForm } from '@/chat/transcript/QuoteCommentForm'
import { useTranscriptSelection } from '@/chat/transcript/use-transcript-selection'
import { userKey } from '@/chat/composer/ask-keys'
import { isMac } from '@/lib/platform'
import { ariaShortcut } from '@/lib/shortcuts'
import { caretRef, paintQuote, type TranscriptSelection } from '@/chat/transcript/transcript-quote'

/**
 * Replying to a passage of the chat: a selection in the transcript gets a small "Reply" button at its caret (above
 * the first line when selected upward, below the last otherwise; or ⌘⌥C, only while there is one, as in an artifact); Reply turns it into the comment form, the passage painted
 * meanwhile (the field takes the focus, and with it the selection). "Add to message" hands the passage and the
 * comment to `onAdd`, which attaches them to the next message; Esc or Cancel drops them, and so does a click elsewhere
 * while nothing is written (with a comment written the form stays). While the chat is not on screen the form is put
 * away, with what was written, and comes back with the chat.
 */
export function TranscriptQuoteMenu({
  container,
  disabled,
  onAdd
}: {
  /** The transcript: selections outside it are not offered. */
  container: HTMLElement | null
  /** The chat is not on screen. */
  disabled?: boolean
  onAdd: (selection: TranscriptSelection, comment: string) => Promise<void>
}) {
  const [form, setForm] = useState<TranscriptSelection | null>(null)
  /** What is written in the form so far: kept while the chat is away. */
  const [draft, setDraft] = useState('')
  const [selection, clearSelection] = useTranscriptSelection(container, !disabled && !form)
  const shown = disabled ? null : (form ?? selection)

  // The passage stays painted while its comment is written (and on screen).
  useEffect(() => {
    if (!form || disabled) return
    paintQuote(form.range)
    return () => paintQuote(null)
  }, [form, disabled])

  const reply = () => {
    if (!selection) return
    setDraft('')
    setForm(selection)
    document.getSelection()?.removeAllRanges()
  }
  // ⌘⌥C while a passage is selected: not a menu accelerator, which would take the shortcut from artifacts.
  useEffect(() => {
    if (!selection || form || disabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyC' || !e.altKey || e.shiftKey || !(isMac ? e.metaKey : e.ctrlKey) || !userKey(e)) return
      e.preventDefault()
      reply()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const close = () => {
    setForm(null)
    setDraft('')
    clearSelection()
  }
  const anchor = useMemo(() => caretRef(shown), [shown])

  return (
    <Popover open={!!shown} onOpenChange={(open) => !open && close()}>
      {anchor && <PopoverAnchor virtualRef={anchor} className="hidden" />}
      <PopoverContent
        // Remounted between the button and the form, so `useOverlayOpen` sees the change (it watches <body>'s children).
        key={form ? 'form' : 'button'}
        side={shown?.backward ? 'top' : 'bottom'}
        align="center"
        sideOffset={6}
        updatePositionStrategy="always"
        padding={form ? 'none' : 'sm'}
        className={form ? 'w-80' : 'w-auto'}
        // The button is a passing thing, like a link's card: Renshi's browser stays live under it. The form is an overlay.
        {...(!form && { 'data-overlay-ignore': '' })}
        // The button leaves the selection and the focus where they are; the form puts the caret in its field.
        onOpenAutoFocus={(e) => !form && e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        // A comment written is not lost to a stray click: Esc or Cancel drops it.
        onInteractOutside={(e) => {
          if (form && draft.trim()) e.preventDefault()
        }}
      >
        {form ? (
          <QuoteCommentForm
            quote={normaliseQuote(form.text)}
            initial={draft}
            onChange={setDraft}
            onCancel={close}
            onSubmit={(comment) => {
              const quoted = form
              close()
              void onAdd(quoted, comment)
            }}
          />
        ) : (
          <Button
            variant="ghost"
            size="xs"
            aria-keyshortcuts={ariaShortcut(COMMENT_SELECTION_KEYS)}
            // Pressing it must not drop the selection it replies to.
            onMouseDown={(e) => e.preventDefault()}
            onClick={reply}
          >
            <TextQuoteIcon data-icon="inline-start" />
            Reply
            <ButtonShortcut keys={COMMENT_SELECTION_KEYS} />
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
