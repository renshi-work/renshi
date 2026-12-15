import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SelectionActions } from '@/components/SelectionActions'
import type { CodeSelection } from '@/components/code-editor'

const GAP = 8
const EDGE = 8

/** The selection toolbar over selected code, as `NoteBubbleMenu` is over a document's: while the code has the focus and the selection is in view. */
export function SelectionToolbar({
  selection,
  scroller,
  onComment,
  onAddToChat
}: {
  selection: CodeSelection
  scroller: HTMLElement | null
  onComment?: () => void
  onAddToChat?: () => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(true)
  useEffect(() => {
    const read = () => setFocused(!!scroller?.contains(document.activeElement))
    read()
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', read)
    return () => {
      document.removeEventListener('focusin', read)
      document.removeEventListener('focusout', read)
    }
  }, [scroller])

  useLayoutEffect(() => {
    const el = bar.current
    const own = el?.getBoundingClientRect()
    const pane = scroller?.getBoundingClientRect()
    if (!el || !own || !pane) return
    const { rect } = selection
    el.style.visibility = rect.bottom < pane.top || rect.top > pane.bottom ? 'hidden' : 'visible'
    const above = rect.top - GAP - own.height
    // Under the selection when there is no room above it in the pane.
    const top = above >= pane.top - own.height / 2 ? above : Math.min(rect.bottom + GAP, pane.bottom - own.height - EDGE)
    // Over the code's own pane, never over what is beside it.
    el.style.left = `${Math.max(pane.left + EDGE, Math.min(rect.left, pane.right - own.width - EDGE))}px`
    el.style.top = `${top}px`
  }, [selection, scroller, focused])

  if (!focused) return null
  return createPortal(
    // In the body: a transformed ancestor (the main area's entrance animation) would capture `fixed`.
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection"
      data-overlay-ignore=""
      className="fixed z-50 flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <SelectionActions onComment={onComment} onAddToChat={onAddToChat} />
    </div>,
    document.body
  )
}
