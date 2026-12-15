import type { MouseEvent } from 'react'
import { MessageSquarePlusIcon, TextQuoteIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ToolbarButton } from '@/components/ToolbarButton'
import { COMMENT_SELECTION_KEYS } from '../../../shared/core/shortcuts'
import { ariaShortcut } from '@/lib/shortcuts'

/** A press on the toolbar leaves the selection, and the focus, in the text. */
const keepSelection = (e: MouseEvent) => e.preventDefault()

/** What can be done with selected text of a file, document or code: the first buttons of the toolbar over it. `compact`: no room for their words. */
export function SelectionActions({ onComment, onAddToChat, compact }: { onComment?: () => void; onAddToChat?: () => void; compact?: boolean }) {
  if (compact) {
    return (
      <>
        {onComment && (
          <ToolbarButton tooltip="Comment" shortcut={COMMENT_SELECTION_KEYS} aria-label="Comment" aria-keyshortcuts={ariaShortcut(COMMENT_SELECTION_KEYS)} onMouseDown={keepSelection} onClick={onComment}>
            <MessageSquarePlusIcon className="size-3.5" />
          </ToolbarButton>
        )}
        {onAddToChat && (
          <ToolbarButton tooltip="Add to chat" aria-label="Add to chat" onMouseDown={keepSelection} onClick={onAddToChat}>
            <TextQuoteIcon className="size-3.5" />
          </ToolbarButton>
        )}
      </>
    )
  }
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
