import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronsRightIcon, EyeOffIcon, GlobeIcon, PencilIcon, SquareArrowOutUpRightIcon, Trash2Icon } from 'lucide-react'
import type { Bookmark, BookmarkOwner } from '../shared'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { BookmarkCard } from './BookmarkCard'
import { Button } from '@renshi/design/components/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger
} from '@renshi/design/components/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { useReorderDrag } from '@/hooks/use-reorder-drag'
import { applySettings } from '@/hooks/use-settings'
import { siteIcon } from './browser-history'
import { isMac } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

const BOOKMARK_DRAG_TYPE = 'application/x-renshi-bookmark'
/** Room kept at the end for » when some bookmarks do not fit. */
const OVERFLOW_BUTTON = 28

function BookmarkIcon({ favicons, url }: { favicons: Record<string, string>; url: string }) {
  const icon = siteIcon(favicons, url)
  return icon ? <img src={icon} alt="" className="size-3.5 shrink-0 rounded-sm" /> : <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
}

/**
 * The browser's bookmarks (its identity's, or the Private browsers') under its toolbar, in order: a click loads one in the current tab, ⌘-click or a
 * middle click in a new tab, a drag reorders. Those that do not fit go behind » at the end. Right-click: Open in new
 * tab, Edit… (the card under the bookmark), Delete (at once), Hide bookmarks bar.
 */
export function BrowserBookmarksBar({
  owner,
  bookmarks,
  favicons,
  editing,
  onEdit,
  onOpen,
  onHide
}: {
  owner: BookmarkOwner
  bookmarks: Bookmark[]
  favicons: Record<string, string>
  /** The bookmark whose card is open under it (the star's card is the address bar's). */
  editing: string | null
  onEdit: (id: string | null) => void
  onOpen: (url: string, newTab: boolean) => void
  onHide: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const items = useRef<(HTMLElement | null)[]>([])
  const [fit, setFit] = useState(bookmarks.length)
  const { over, dragProps } = useReorderDrag<string>(BOOKMARK_DRAG_TYPE, (id, target, side) => {
    void applySettings({ type: 'bookmark.move', owner, id, target, side }).catch(() => {})
  })

  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const measure = () => {
      const list = items.current.slice(0, bookmarks.length)
      const right = (item: HTMLElement | null) => (item ? item.offsetLeft + item.offsetWidth : Infinity)
      if (right(list[list.length - 1] ?? null) <= el.clientWidth) return setFit(bookmarks.length)
      const limit = el.clientWidth - OVERFLOW_BUTTON
      let n = 0
      while (n < list.length && right(list[n]) <= limit) n++
      setFit(n)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [bookmarks])

  const newTab = (e: { metaKey: boolean; ctrlKey: boolean }) => (isMac ? e.metaKey : e.ctrlKey)
  const hidden = bookmarks.slice(fit)

  return (
    <div className="relative flex h-7 shrink-0 items-center border-b px-1.5">
      <div ref={container} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden" role="toolbar" aria-label="Bookmarks">
        {bookmarks.map((b, i) => (
          <Popover key={b.id} open={editing === b.id} onOpenChange={(open) => !open && onEdit(null)}>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <PopoverAnchor asChild>
                  <button
                    ref={(el) => {
                      items.current[i] = el
                    }}
                    type="button"
                    {...dragProps(b.id)}
                    tabIndex={i < fit ? 0 : -1}
                    aria-hidden={i >= fit || undefined}
                    className={cn(
                      'relative flex h-6 max-w-40 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50',
                      i >= fit && 'invisible'
                    )}
                    onClick={(e) => onOpen(b.url, newTab(e))}
                    onAuxClick={(e) => e.button === 1 && onOpen(b.url, true)}
                  >
                    {over?.item === b.id && (
                      <span aria-hidden className={cn('absolute inset-y-1 w-0.5 rounded-full bg-primary', over.side === 'before' ? '-left-0.5' : '-right-0.5')} />
                    )}
                    <BookmarkIcon favicons={favicons} url={b.url} />
                    <span className="truncate">{b.name}</span>
                  </button>
                </PopoverAnchor>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-52">
                <ContextMenuItem onSelect={() => onOpen(b.url, true)}>
                  <SquareArrowOutUpRightIcon />
                  Open in new tab
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onEdit(b.id)}>
                  <PencilIcon />
                  Edit…
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void applySettings({ type: 'bookmark.remove', owner, id: b.id }).catch(() => {})}>
                  <Trash2Icon />
                  Delete
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={onHide}>
                  <EyeOffIcon />
                  Hide bookmarks bar
                  <ContextMenuShortcut>{shortcutLabel(SHORTCUTS.toggleBookmarksBar.keys)}</ContextMenuShortcut>
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
            <PopoverContent align="start" className="w-72">
              {editing === b.id && <BookmarkCard owner={owner} bookmark={b} onDone={() => onEdit(null)} />}
            </PopoverContent>
          </Popover>
        ))}
      </div>
      {hidden.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" className="absolute right-1.5" aria-label={`${hidden.length} more bookmarks`}>
              <ChevronsRightIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {hidden.map((b) => (
              <DropdownMenuItem key={b.id} onSelect={() => onOpen(b.url, false)}>
                <BookmarkIcon favicons={favicons} url={b.url} />
                <span className="truncate">{b.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
