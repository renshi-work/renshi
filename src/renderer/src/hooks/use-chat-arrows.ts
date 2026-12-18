import { useEffect } from 'react'
import { caretField } from '../../../shared/core/caret'
import { overlayOpen } from '@/hooks/use-overlay-open'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { isMac } from '@/lib/platform'

/** ⌘← / ⌘→ are not the chats' now: the focused field holds text (its caret moves), or a dialog or a menu is open. */
export const keepsChatArrows = (offset: 1 | -1): boolean => caretField(document, offset) === 'text' || overlayOpen()

/**
 * macOS: ⌘← / ⌘→ in an empty text field change chat. They are menu keys (`CHAT_ARROWS`), but a text field may take the
 * press for its caret before the menu sees it: an empty one has no caret to move, so it is given away here, and
 * prevented, so the menu does not run it as well. The one shortcut with a renderer handler. A page's field and an app
 * view's are main's (`src/main/shell/chat-arrows.ts`).
 */
export function useChatArrows(cycle: (offset: 1 | -1) => void) {
  const run = useStableCallback(cycle)
  useEffect(() => {
    if (!isMac) return
    const onKey = (e: KeyboardEvent) => {
      // The user's own key only: never one an app's page made (`FramePlace.key`).
      if (!e.isTrusted || !e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented || e.isComposing) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (caretField(document) !== 'empty' || overlayOpen()) return
      e.preventDefault()
      run(e.key === 'ArrowRight' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [run])
}
