import { useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Attachable } from '../../../../shared/attachables'
import type { ChatId } from '../../../../shared/core/ids'
import type { QueuedMessage } from '../../../../shared/core/transcript'
import { isQuote, normaliseQuote, quoteTitle, type TranscriptQuote } from '../../../../features/quotes/shared'
import { quotesClient } from '../../../../features/quotes/renderer'
import type { useMessageScroller } from '@renshi/design/components/message-scroller'
import { createRevealer, revealQuote, type TranscriptSelection } from '@/chat/transcript/transcript-quote'
import { errorMessage } from '@/lib/errors'

export type MessageScrollerApi = ReturnType<typeof useMessageScroller>

/**
 * A chat's replies on passages of its transcript (`TranscriptQuote`): adding one from a selection, editing an unsent
 * one's comment beside its pill, and showing a sent one's passage again. `Chat` hands over what it owns: its message
 * box (`editor`), its way of putting a pill there while main makes the artifact (`place`), and where errors go.
 */
export function useTranscriptQuotes({
  chatId,
  artifacts,
  attached,
  queue,
  editor,
  place,
  onError
}: {
  chatId: ChatId
  artifacts: Attachable[]
  /** The ids attached to the chat's next message. */
  attached: string[]
  queue: QueuedMessage[]
  /** The message box, read when needed. */
  editor: () => Editor | null
  place: (titles: string[], create: () => Promise<string[]>, at?: number) => Promise<void>
  onError: (message: string) => void
}) {
  /** The transcript's element (`MessageScrollerContent`'s ref): where selections and passages are looked for. */
  const [transcript, setTranscript] = useState<HTMLDivElement | null>(null)
  /** The scroller's own controls (`ScrollerBridge`): a jump made with them stops it following the end. */
  const [scroller, setScroller] = useState<MessageScrollerApi | null>(null)
  /** The chat's channel to its folds and rows (`RevealContext`). */
  const [revealer] = useState(createRevealer)
  /** The reply whose comment is being edited, beside its pill (in the message box or a queued message). */
  const [editing, setEditing] = useState<{ id: string; element: HTMLElement } | null>(null)

  /** A reply's comment can change until it goes: in the message box, or in a queued message. */
  const editable = (quote: TranscriptQuote) =>
    !quote.sent && (attached.includes(quote.id) || queue.some((m) => m.parts.some((p) => 'artifactId' in p && p.artifactId === quote.id)))
  // Gone from the message (taken off, sent) the editing ends.
  const quote = editing && artifacts.find((a): a is TranscriptQuote => a.id === editing.id && isQuote(a) && editable(a))

  /**
   * The passage and its comment become a pill at the end of the message, the caret after it at once (its pending pill
   * is placed before main answers), so Enter sends.
   */
  const add = async ({ text, itemId, source, tool }: TranscriptSelection, comment: string) => {
    const passage = normaliseQuote(text)
    const doc = editor()?.state.doc
    const placed = place([quoteTitle({ quote: passage, comment })], async () => [await quotesClient.add(chatId, { itemId, source, tool, quote: passage, comment })], doc ? doc.content.size - 1 : undefined)
    editor()?.commands.focus('end')
    await placed
  }
  const endEdit = () => {
    setEditing(null)
    editor()?.commands.focus()
  }
  /** The new comment of the reply being edited. */
  const save = (comment: string) => {
    if (!editing) return
    const { id } = editing
    endEdit()
    void quotesClient.update(chatId, id, comment).catch((err) => onError(errorMessage(err)))
  }
  /** A sent reply's passage: its folds opened, scrolled to, and painted for a moment. */
  const show = (reply: TranscriptQuote) => {
    if (!transcript) return
    const scrollToMessage = (id: string) => scroller?.scrollToMessage(id, { align: 'start', behavior: 'instant' })
    void revealQuote(transcript, revealer, reply, scrollToMessage)
      .then((found) => found || onError('That passage is no longer in this chat.'))
      .catch((err) => onError(errorMessage(err)))
  }
  /** A reply's pill clicked (`element`, the pill): its comment edited while it can change, else its passage shown. */
  const open = (reply: TranscriptQuote, element?: HTMLElement) => {
    if (element && editable(reply)) setEditing({ id: reply.id, element })
    else show(reply)
  }

  return {
    transcript,
    setTranscript,
    setScroller,
    revealer,
    /** The reply being edited and its pill, if any. */
    editing: quote && editing ? { quote, pill: editing.element } : null,
    add,
    open,
    save,
    endEdit
  }
}
