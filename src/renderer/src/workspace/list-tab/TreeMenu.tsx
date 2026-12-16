import { useState, type ReactElement, type ReactNode } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'

/**
 * The right-click menu of a tree, one for all its rows (`TreeRow`s, by their key): `menuOf` gives the row's entries, null
 * for none. `children` is the `role="tree"` element, given the key of the row whose menu is open (`outlined`).
 */
export function TreeMenu({ menuOf, children }: { menuOf: (key: string) => ReactNode; children: (openKey: string | null) => ReactElement }) {
  const [key, setKey] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const entries = key === null ? null : menuOf(key)
  return (
    <ContextMenu onOpenChange={setOpen}>
      <ContextMenuTrigger
        asChild
        onContextMenu={(e) => {
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key
          if (row !== undefined && menuOf(row)) setKey(row)
          // Between the rows: no menu.
          else e.preventDefault()
        }}
      >
        {children(open ? key : null)}
      </ContextMenuTrigger>
      {entries && <ContextMenuContent className="w-54">{entries}</ContextMenuContent>}
    </ContextMenu>
  )
}
