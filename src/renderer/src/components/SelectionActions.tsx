import type { MouseEvent } from 'react'
import { MessageSquarePlusIcon, TextQuoteIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { COMMENT_SELECTION_KEYS } from '../../../shared/core/shortcuts'
import { ariaShortcut } from '@/lib/shortcuts'

/** A press on the toolbar leaves the selection, and the focus, in the text. */
const keepSelection = (e: MouseEvent) => e.preventDefault()

/** What can be done with selected text of a file, document or code: the first buttons of the toolbar over it. */
export function SelectionActions({ onComment, onAddToChat }: { onComment?: () => void; onAddToChat?: () => void }) {
  return (
    <>
      {onComment && (
        <Button variant="ghost" size="sm" className="px-2" aria-keyshortcuts={ariaShortcut(COMMENT_SELECTION_KEYS)} onMouseDown={keepSelection} onClick={onComment}>
          <MessageSquarePlusIcon data-icon="inline-start" />
          Comment
          <ButtonShortcut keys={COMMENT_SELECTION_KEYS} />
        </Button>
      )}
      {onAddToChat && (
        <Button variant="ghost" size="sm" className="px-2" onMouseDown={keepSelection} onClick={onAddToChat}>
          <TextQuoteIcon data-icon="inline-start" />
          Add to chat
        </Button>
      )}
    </>
  )
}
