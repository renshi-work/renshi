import { useState, type MouseEvent } from 'react'
import { ExternalLinkIcon, PinIcon, PuzzleIcon, SettingsIcon, UndoIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { ToolbarButton } from '@/components/ToolbarButton'
import { cn } from '@/lib/utils'
import type { ToolbarExtension } from '../../shared'
import { ExtensionIcon } from './ExtensionIcon'
import { ExtensionItems, type ExtensionActions } from './ExtensionIconMenu'
import type { ExtensionsMenuRow } from './toolbar-extensions'

interface ExtensionsMenuProps {
  identity: string
  rows: ExtensionsMenuRow[]
  /** A chat controls the browser: "Chat ‹n›", or null when its chat is not known here. */
  controlled: { chat: string } | null
  actions: ExtensionActions
  /** Opens the Chrome Web Store in a tab of this browser. */
  onStore: () => void
  onTakeBack: () => void
}

/**
 * The puzzle (1c, 5b, 6e): "Extensions on ‹identity›", a row per extension (a click opens its popup, its submenu the
 * rest; turned off: grey with "Off"; in a browser a chat controls, the hidden ones grey with "Hidden" and the line that
 * says why, with Take back), Manage extensions… and the Chrome Web Store (a tab here).
 */
export function ExtensionsMenu(props: ExtensionsMenuProps) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton data-focus-part="puzzle" data-extensions-anchor="" variant={open ? 'secondary' : 'ghost'} aria-label="Extensions">
          <PuzzleIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <ExtensionsMenuItems {...props} onClose={() => setOpen(false)} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The puzzle folded into ⋯ in the narrowest panel: "Extensions", its submenu the puzzle's menu. `onClose` closes ⋯ (a
 * row's click opens its popup, under ⋯).
 */
export function ExtensionsSubmenu(props: ExtensionsMenuProps & { onClose: () => void }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <PuzzleIcon />
        Extensions
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        <ExtensionsMenuItems {...props} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** The puzzle menu's items, in its dropdown or in ⋯'s submenu. */
function ExtensionsMenuItems({ identity, rows, controlled, actions, onStore, onTakeBack, onClose }: ExtensionsMenuProps & { onClose: () => void }) {
  /** A row's click: its popup (the submenu still opens on hover and with the keyboard). */
  const openRow = (e: MouseEvent, item: ToolbarExtension) => {
    if (!item.popup || item.off) return
    e.preventDefault()
    onClose()
    actions.open(item)
  }
  return (
    <>
      <DropdownMenuLabel className="truncate">Extensions on {identity}</DropdownMenuLabel>
      {rows.map(({ item, look }) =>
        look === 'hidden' ? (
          <DropdownMenuItem key={item.id} disabled>
            <ExtensionIcon icon={item.icon} off />
            <span className="flex-1 truncate">{item.name}</span>
            <span className="text-xs text-muted-foreground">Hidden</span>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub key={item.id}>
            <DropdownMenuSubTrigger onClick={(e) => openRow(e, item)}>
              <ExtensionIcon icon={item.icon} off={look === 'off'} />
              <span className={cn('flex-1 truncate', look === 'off' && 'text-muted-foreground')}>{item.name}</span>
              {look === 'off' ? (
                <span className="text-xs text-muted-foreground">Off</span>
              ) : (
                item.pinned && <PinIcon role="img" aria-label="Pinned" className="text-muted-foreground" />
              )}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60">
              <ExtensionItems menu="dropdown" item={item} identity={identity} actions={actions} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )
      )}
      <DropdownMenuSeparator />
      {controlled && (
        <>
          <p className="px-1.5 pt-1 pb-1.5 text-xs text-muted-foreground">
            {controlled.chat} controls this browser. What agents can’t use is hidden here.
          </p>
          <DropdownMenuItem onSelect={onTakeBack}>
            <UndoIcon />
            Take back
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem onSelect={actions.manage}>
        <SettingsIcon />
        Manage extensions…
      </DropdownMenuItem>
      {!controlled && (
        <DropdownMenuItem onSelect={onStore}>
          <ExternalLinkIcon />
          Chrome Web Store
        </DropdownMenuItem>
      )}
    </>
  )
}
