import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SuggestionProps } from '@tiptap/suggestion'
import type { KeyRelay } from './note-editor'
import { cn } from '@/lib/utils'

/**
 * A suggestion's menu ("/" blocks, "@" mentions), anchored at the caret by the suggestion plugin's `mount`. Focus stays
 * in the editor: it forwards ↑ ↓ ↵ through `keys`. `children` is what shows instead of the list (nothing found, a
 * search on its way) when there are no items.
 */
export function CaretMenu<T>({
  menu,
  keys,
  label,
  itemKey,
  renderItem,
  className,
  children
}: {
  menu: SuggestionProps<T, T>
  keys: KeyRelay
  label: string
  itemKey: (item: T) => string
  renderItem: (item: T) => ReactNode
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState(0)
  const [query, setQuery] = useState(menu.query)
  const { items, command, mount } = menu
  // A new query starts at the top again (adjusting state while rendering, not in an effect).
  if (query !== menu.query) {
    setQuery(menu.query)
    setSelected(0)
  }
  const current = Math.min(selected, Math.max(items.length - 1, 0))

  // Each update brings a new `mount`, but the first one keeps following the caret: mounting again would flicker.
  const firstMount = useRef(mount)
  useLayoutEffect(() => (ref.current ? firstMount.current(ref.current) : undefined), [])

  useEffect(() => {
    keys.set((event) => {
      if (!items.length) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setSelected((current + step + items.length) % items.length)
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        command(items[current])
        return true
      }
      return false
    })
    return () => keys.set(null)
  }, [keys, items, current, command])

  useEffect(() => {
    ref.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return createPortal(
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      className={cn('z-50 flex max-h-80 flex-col overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md', className)}
      // Keep the caret (and the menu) in the editor while clicking.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length ? (
        <>
          <div className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{label}</div>
          {items.map((item, i) => (
            <button
              key={itemKey(item)}
              type="button"
              role="option"
              aria-selected={i === current}
              data-selected={i === current}
              onMouseEnter={() => setSelected(i)}
              onClick={() => command(item)}
              className={cn('flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none', i === current && 'bg-accent text-accent-foreground')}
            >
              {renderItem(item)}
            </button>
          ))}
        </>
      ) : (
        children
      )}
    </div>,
    document.body
  )
}
