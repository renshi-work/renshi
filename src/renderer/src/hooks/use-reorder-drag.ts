import { useState } from 'react'
import type { DragEvent } from 'react'

export type DropSide = 'before' | 'after'

/**
 * Reorders a row (or column) of items with HTML5 drag and drop: every item is both a drag
 * source and a drop target, and the pointer's half of the target decides whether the dragged
 * item lands before or after it. `over` is the target under the pointer, for a drop indicator.
 */
export function useReorderDrag<T extends string>(
  type: string,
  onMove: (item: T, target: T, side: DropSide) => void,
  orientation: 'horizontal' | 'vertical' = 'horizontal'
) {
  const [over, setOver] = useState<{ item: T; side: DropSide } | null>(null)

  const sideOf = (e: DragEvent): DropSide => {
    const rect = e.currentTarget.getBoundingClientRect()
    return orientation === 'horizontal'
      ? e.clientX < rect.left + rect.width / 2
        ? 'before'
        : 'after'
      : e.clientY < rect.top + rect.height / 2
        ? 'before'
        : 'after'
  }

  const dragProps = (item: T) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(type, item)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragEnd: () => setOver(null),
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(type)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const side = sideOf(e)
      setOver((o) => (o?.item === item && o.side === side ? o : { item, side }))
    },
    onDragLeave: () => setOver((o) => (o?.item === item ? null : o)),
    onDrop: (e: DragEvent) => {
      setOver(null)
      const dragged = e.dataTransfer.getData(type)
      if (!dragged) return
      e.preventDefault()
      onMove(dragged as T, item, sideOf(e))
    }
  })

  return { over, dragProps }
}
