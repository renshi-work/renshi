import type { ReactNode } from 'react'
import { ArrowLeftIcon, CheckIcon, FolderOpenIcon, MoreHorizontalIcon, PaperclipIcon, Trash2Icon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { SHOW_IN_FOLDER } from '@/lib/platform'

/** An entry of the ⋯ menu, next to Show in Finder. */
export interface DetailMenuItem {
  icon: LucideIcon
  label: string
  onSelect: () => void
  disabled?: boolean
}

/** What acts on the item: its own buttons, Attach and the ⋯ menu. */
export interface DetailActionsProps {
  /** The item's own buttons, before Attach. */
  actions?: ReactNode
  attached: boolean
  onAttach: () => void
  /** Entries before Show in Finder. */
  menu?: DetailMenuItem[]
  /** Show in Finder; left out for items that are not files of their own. */
  onReveal?: () => void
  onDelete?: () => void
  /** Names what Delete removes when it is not what the header shows ("Delete folder"). */
  deleteLabel?: string
  deleteDisabled?: boolean
}

/**
 * The item's actions at the end of its header: its own buttons, Attach
 * and the ⋯ menu. The menu is the same everywhere: the item's entries, Show in Finder, then
 * Delete; an item with none of them has no menu.
 */
function DetailActions({ actions, attached, onAttach, menu = [], onReveal, onDelete, deleteLabel = 'Delete', deleteDisabled }: DetailActionsProps) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {actions}
      <Button variant={attached ? 'secondary' : 'outline'} size="sm" onClick={onAttach}>
        {attached ? <CheckIcon data-icon="inline-start" /> : <PaperclipIcon data-icon="inline-start" />}
        {attached ? 'Attached' : 'Attach'}
      </Button>
      {(menu.length > 0 || onReveal || onDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More">
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuGroup>
              {menu.map((item) => (
                <DropdownMenuItem key={item.label} disabled={item.disabled} onSelect={item.onSelect}>
                  <item.icon />
                  {item.label}
                </DropdownMenuItem>
              ))}
              {onReveal && (
                <DropdownMenuItem onSelect={onReveal}>
                  <FolderOpenIcon />
                  {SHOW_IN_FOLDER}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem variant="destructive" disabled={deleteDisabled} onSelect={onDelete}>
                    <Trash2Icon />
                    {deleteLabel}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/**
 * The header of an item opened from a workspace list (ListDetail): the way back when the list is
 * hidden (else the item's icon), its title, badges and facts, then its actions (DetailActions). A
 * file inside a folder item is titled by its own name: the tree or the strip beside it shows where it is.
 */
export function DetailHeader({
  onBack,
  icon,
  title,
  badges,
  sent,
  facts,
  ...actions
}: DetailActionsProps & {
  /** Set when the list is hidden behind the item. */
  onBack?: () => void
  /** Shown in place of the back arrow. */
  icon?: ReactNode
  title: string
  badges?: ReactNode
  /** Already sent with a message. */
  sent?: boolean
  /** The quiet line under the title. */
  facts?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2">
      <div className="flex min-w-36 flex-1 items-center gap-2">
        {onBack ? (
          <Button variant="ghost" size="icon-sm" className="-ml-1" onClick={onBack} aria-label="Back to the list">
            <ArrowLeftIcon />
          </Button>
        ) : (
          icon
        )}
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-sm font-medium">{title}</h2>
            {badges}
            {sent && <Badge variant="outline">Sent</Badge>}
          </div>
          {facts && <span className="truncate text-xs text-muted-foreground tabular-nums">{facts}</span>}
        </div>
      </div>
      <DetailActions {...actions} />
    </header>
  )
}
