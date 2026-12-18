import { useState, type ReactElement, type ReactNode } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'

/**
 * The right-click menu of a tree, one for all its rows (`TreeRow`s, by their key): `menuOf` gives the row's entries, null
 * for none. `blankMenu`: the menu of the room around the rows (none without it). `children` is the element the menu
 * covers (the tree, or its scroll area so the room under the rows counts), given the key of the row whose menu is open
 * (`outlined`).
 */
export function TreeMenu({
  menuOf,
  blankMenu,
  children
}: {
  menuOf: (key: string) => ReactNode
  blankMenu?: ReactNode
  children: (openKey: string | null) => ReactElement
}) {
  // The row whose menu it is; '' for the room around the rows.
  const [key, setKey] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const entries = key === null ? null : key === '' ? blankMenu : menuOf(key)
  return (
    <ContextMenu onOpenChange={setOpen}>
      <ContextMenuTrigger
        asChild
        onContextMenu={(e) => {
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key
          if (row !== undefined && menuOf(row)) setKey(row)
          else if (row === undefined && blankMenu) setKey('')
          // Between the rows, or a row without one: no menu.
          else e.preventDefault()
        }}
      >
        {children(open && key ? key : null)}
      </ContextMenuTrigger>
      {entries && <ContextMenuContent className="w-54">{entries}</ContextMenuContent>}
    </ContextMenu>
  )
}
