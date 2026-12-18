import { CopyIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@renshi/design/components/context-menu'
import { report } from '@/lib/report'
import type { SiteView } from '../shared'

/**
 * A site view's right-click menu, on its row in the + menu and the launcher: Rename (in place), Copy address, Remove
 * view. That is all a view has.
 */
export function SiteViewMenuItems({ view, onRename, onRemove }: { view: SiteView; onRename: () => void; onRemove: () => void }) {
  return (
    <>
      <ContextMenuItem onSelect={onRename}>
        <PencilIcon />
        Rename
        <ContextMenuShortcut>F2</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => report(navigator.clipboard.writeText(view.url), 'Could not copy the address')}>
        <CopyIcon />
        Copy address
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onRemove}>
        <Trash2Icon />
        Remove view
      </ContextMenuItem>
    </>
  )
}
