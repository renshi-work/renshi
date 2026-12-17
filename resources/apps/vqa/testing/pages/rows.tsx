import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { cn } from '@renshi/ui'

/** Rows drawn beyond the edges, so a quick scroll shows no gap. */
const OVERSCAN = 12

export interface RowsHandle {
  /** Brings a row into view, the least scroll needed. */
  show(index: number): void
  focus(): void
}

/**
 * A list of rows of one height that draws only those on screen: 1,000 tests scroll as 20 do. The list is one focusable
 * element (a tree, a list): the keys move a row of its own, never the browser's focus from row to row.
 */
export function Rows<T>({
  items,
  rowHeight,
  render,
  onKeyDown,
  label,
  role = 'tree',
  className,
  handle,
  footer
}: {
  items: T[]
  rowHeight: number
  render: (item: T, index: number) => ReactNode
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  label: string
  role?: 'tree' | 'list'
  className?: string
  handle?: Ref<RowsHandle>
  /** Under the rows, scrolled with them. */
  footer?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const node = box.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useImperativeHandle(handle, () => ({
    show(index) {
      const node = box.current
      if (!node) return
      const from = index * rowHeight
      if (from < node.scrollTop) node.scrollTop = from
      else if (from + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = from + rowHeight - node.clientHeight
    },
    focus: () => box.current?.focus({ preventScroll: true })
  }))

  const first = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN)
  const last = Math.min(items.length, Math.ceil((top + (height || 800)) / rowHeight) + OVERSCAN)
  const shown = []
  for (let i = first; i < last; i++) shown.push(render(items[i], i))

  return (
    <div
      ref={box}
      role={role}
      aria-label={label}
      tabIndex={0}
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      onKeyDown={onKeyDown}
      className={cn('relative min-h-0 flex-1 overflow-y-auto outline-none', className)}
    >
      <div style={{ height: items.length * rowHeight }} className="relative">
        <div style={{ transform: `translateY(${first * rowHeight}px)` }}>{shown}</div>
      </div>
      {footer}
    </div>
  )
}
