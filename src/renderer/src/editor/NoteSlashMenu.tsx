import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { KeyRelay, SlashItem, SlashMenuProps } from './note-editor'
import { cellAt } from './note-table'
import { cn } from '@/lib/utils'

/**
 * The "/" block menu of the notepad (in a table cell, the table's actions), anchored at the caret by the suggestion plugin's `mount`.
 * Focus stays in the editor: it forwards ↑ ↓ ↵ through `keys`.
 */
export function NoteSlashMenu({ menu, keys }: { menu: SlashMenuProps; keys: KeyRelay }) {
  const ref = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState(0)
  const [query, setQuery] = useState(menu.query)
  const { items, command, mount } = menu
  const inTable = !!cellAt(menu.editor.state)
  const title = inTable ? 'Table' : 'Blocks'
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
      aria-label={title}
      className="z-50 flex max-h-80 w-64 flex-col overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      // Keep the caret (and the menu) in the editor while clicking.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length ? (
        <>
          <div className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{title}</div>
          {items.map((block: SlashItem, i) => (
            <button
              key={block.id}
              type="button"
              role="option"
              aria-selected={i === current}
              data-selected={i === current}
              onMouseEnter={() => setSelected(i)}
              onClick={() => command(block)}
              className={cn('flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none', i === current && 'bg-accent text-accent-foreground')}
            >
              {block.description ? (
                <>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background">
                    <block.icon className="size-4" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{block.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{block.description}</span>
                  </span>
                </>
              ) : (
                <>
                  <block.icon className={cn('size-4 shrink-0', block.destructive ? 'text-destructive' : 'text-muted-foreground')} aria-hidden />
                  <span className={cn('min-w-0 flex-1 truncate', block.destructive && 'text-destructive')}>{block.title}</span>
                </>
              )}
              {block.shortcut && <span className="font-mono text-xs text-muted-foreground">{block.shortcut}</span>}
            </button>
          ))}
        </>
      ) : (
        <div className="px-2 py-1.5 text-sm text-muted-foreground">{inTable ? 'No matching actions' : 'No matching blocks'}</div>
      )}
    </div>,
    document.body
  )
}
