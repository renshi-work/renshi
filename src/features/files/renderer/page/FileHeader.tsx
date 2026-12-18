import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, CodeIcon, EllipsisIcon, FolderIcon, MessageSquareTextIcon, PaperclipIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { MiddleText } from '@/components/MiddleText'
import { ToolbarButton } from '@/components/ToolbarButton'
import { shortcutLabel } from '@/lib/shortcuts'
import { NameField } from '@/workspace/list-tab'
import { cn } from '@/lib/utils'
import { droppedFolders } from './path-room'
import type { PageHeaderProps, PageMenuItem, PathFile, PathSegment } from './types'

/**
 * The header of an open file: its path, what its state adds after the name (`status`: the Save chip), then the icons,
 * in one order everywhere: view source, comments, attach, ⋯. Above a folder or an app it is the same without the
 * file's own icons. With no room for all of the path, its folders give way from the left behind a "…" that lists them,
 * then the name in its middle; a tooltip on the name then has all of it.
 */
export function FileHeader({
  path,
  leading,
  onBack,
  actions,
  attached,
  onAttach,
  menu,
  onMenuClosed,
  status,
  source,
  comments
}: PageHeaderProps & {
  /** True: the focus went where the entry picked leads, not back to the button. */
  onMenuClosed?: () => boolean
  status?: ReactNode
  /** Markdown and CSV: their source shows in place of the page or table. */
  source?: { shown: boolean; onToggle: () => void }
  comments?: { open: number; shown: boolean; onToggle: () => void }
}) {
  const groups = menu.filter((group) => group.length > 0)
  const folders = onBack ? [] : path.slice(0, -1)
  const name = path[path.length - 1]
  const { group, nav, sizes, dropped } = usePathRoom()
  // Why the name typed in the path is refused: no room for it beside the field.
  const [refused, setRefused] = useState<string | null>(null)
  const message = name.editing ? refused : null
  return (
    <>
    <header className="flex h-11 shrink-0 items-center gap-3 px-3">
      <div ref={group} className="flex min-w-0 flex-1 items-center gap-2">
        {onBack && (
          <Button variant="ghost" size="icon-sm" className="-ml-1" onClick={onBack} aria-label="Back to the list">
            <ArrowLeftIcon className="size-3.5" />
          </Button>
        )}
        {leading}
        <nav ref={nav} aria-label="Path" className="relative flex min-w-0 items-center gap-1.5 text-2sm">
          {/* Every part at its own width, to tell what fits (`usePathRoom`). */}
          <div ref={sizes} aria-hidden className="invisible absolute flex size-0 overflow-hidden whitespace-nowrap">
            {[...folders, name].map((segment, i) => (
              <span key={i} className={cn('shrink-0', i === folders.length && 'font-medium')}>
                {segment.label}
              </span>
            ))}
          </div>
          {dropped > 0 && (
            <>
              <DroppedFolders folders={folders.slice(0, dropped)} />
              <Next />
            </>
          )}
          {folders.slice(dropped).map((segment, i) => (
            <Fragment key={dropped + i}>
              <Segment segment={segment} />
              <Next />
            </Fragment>
          ))}
          {name.editing ? (
            <NameField key={name.editing.key} editing={name.editing} onMessage={setRefused} className="w-48 shrink" />
          ) : (
            <Segment segment={name} name={{ path: path.map((segment) => segment.label).join('/'), partial: dropped > 0 }} />
          )}
        </nav>
        {status}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions && <span className="mr-1 flex items-center gap-1.5">{actions}</span>}
        {source && (
          <ToolbarButton side="bottom" tooltip="View source" aria-label="View source" variant={source.shown ? 'secondary' : 'ghost'} aria-pressed={source.shown} onClick={source.onToggle}>
            <CodeIcon className="size-3.5" />
          </ToolbarButton>
        )}
        {comments && (
          <ToolbarButton
            side="bottom"
            tooltip="Comments"
            variant={comments.shown ? 'secondary' : 'ghost'}
            size={comments.open ? 'sm' : 'icon-sm'}
            aria-label={comments.open ? `Comments, ${comments.open} open` : 'Comments'}
            aria-pressed={comments.shown}
            onClick={comments.onToggle}
          >
            <span className={cn('flex items-center gap-1.5', comments.open && '-mx-1')}>
              <MessageSquareTextIcon className="size-3.5" />
              {comments.open > 0 && <span className="tabular-nums">{comments.open}</span>}
            </span>
          </ToolbarButton>
        )}
        <ToolbarButton
          side="bottom"
          tooltip={attached ? 'Attached to the chat' : 'Attach to the chat'}
          aria-label={attached ? 'Attached to the chat' : 'Attach to the chat'}
          variant={attached ? 'secondary' : 'ghost'}
          aria-pressed={attached}
          onClick={onAttach}
        >
          <PaperclipIcon className="size-3.5" />
        </ToolbarButton>
        {groups.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More">
                <EllipsisIcon className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-54" onCloseAutoFocus={(e) => onMenuClosed?.() && e.preventDefault()}>
              {groups.map((group, i) => (
                <Fragment key={i}>
                  {i > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuGroup>
                    {group.map((item) => (
                      <MenuItem key={item.label} item={item} />
                    ))}
                  </DropdownMenuGroup>
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
    {message && <p className="-mt-1.5 shrink-0 px-3 pb-2 text-xs text-destructive">{message}</p>}
    </>
  )
}

const Next = () => <ChevronRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />

/** What stands between two parts of the path (`Next` and its gaps), and the "…" with it, in px. */
const BETWEEN = 24
const MORE = 16 + BETWEEN

/** How many folders of the path have no room in the header's left part (`group`), from what each part takes (`sizes`). */
function usePathRoom() {
  const group = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLElement>(null)
  const sizes = useRef<HTMLDivElement>(null)
  const [dropped, setDropped] = useState(0)
  const measure = useRef(() => {
    const [all, path, parts] = [group.current, nav.current, sizes.current]
    if (!all || !path || !parts) return
    const beside = [...all.children].filter((child) => child !== path)
    const gap = parseFloat(getComputedStyle(all).columnGap) || 0
    const room = all.clientWidth - beside.reduce((sum, child) => sum + child.getBoundingClientRect().width + gap, 0)
    const widths = [...parts.children].map((part) => part.getBoundingClientRect().width)
    setDropped(droppedFolders(widths.slice(0, -1).map((width) => width + BETWEEN), widths.at(-1) ?? 0, room, MORE))
  })
  // Its path, the Save chip or the button before it may have changed.
  useLayoutEffect(() => measure.current())
  useEffect(() => {
    const observer = new ResizeObserver(() => measure.current())
    if (group.current) observer.observe(group.current)
    return () => observer.disconnect()
  }, [])
  return { group, nav, sizes, dropped }
}

/** The folders with no room, each with what it holds. */
function DroppedFolders({ folders }: { folders: PathSegment[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Folders above" className={cn(SEGMENT_BUTTON, 'shrink-0 text-muted-foreground')}>
          …
        </button>
      </DropdownMenuTrigger>
      <PathMenu>
        {folders.map((segment, i) =>
          typeof segment.files === 'function' || segment.files?.length ? (
            <DropdownMenuSub key={i}>
              <DropdownMenuSubTrigger>
                <FolderIcon />
                <MiddleText text={segment.label} className="flex-1" />
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-58">
                <FolderFiles files={segment.files} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            <DropdownMenuItem key={i} disabled={!segment.onSelect} onSelect={segment.onSelect}>
              <FolderIcon />
              <MiddleText text={segment.label} className="flex-1" />
            </DropdownMenuItem>
          )
        )}
      </PathMenu>
    </DropdownMenu>
  )
}

/** A menu of the path. What is picked there has the keyboard next (a folder in the tree), not the button. */
function PathMenu({ children }: { children: ReactNode }) {
  const picked = useRef(false)
  return (
    <DropdownMenuContent
      align="start"
      className="w-58"
      onClickCapture={(e) => (picked.current = !!(e.target as Element).closest('[role="menuitem"]:not([aria-haspopup])'))}
      onKeyDownCapture={(e) => (picked.current = e.key === 'Enter' || e.key === ' ')}
      onCloseAutoFocus={(e) => picked.current && e.preventDefault()}
    >
      {children}
    </DropdownMenuContent>
  )
}

function FolderFiles({ files }: { files: NonNullable<PathSegment['files']> }) {
  const [listed, setListed] = useState<PathFile[] | null>(Array.isArray(files) ? files : null)
  const [load] = useState(() => files)
  useEffect(() => {
    if (Array.isArray(load)) return
    let gone = false
    load().then(
      (found) => !gone && setListed(found),
      () => !gone && setListed([])
    )
    return () => {
      gone = true
    }
  }, [load])
  if (!listed) return <Spinner className="mx-auto my-2 size-3.5" />
  if (!listed.length) return <p className="px-2 py-1.5 text-xs text-muted-foreground">Empty folder</p>
  return listed.map((file) => (
    <DropdownMenuItem key={file.label} onSelect={file.onSelect}>
      {file.folder ? <FolderIcon /> : <FileTypeIcon file={file.label} />}
      <MiddleText text={file.label} className="flex-1" />
      {file.current && <CheckIcon aria-label="Open" className="ml-auto" />}
    </DropdownMenuItem>
  ))
}

function MenuItem({ item }: { item: PageMenuItem }) {
  if (item.submenu) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <item.icon />
          {item.label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>{item.submenu}</DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }
  return (
    <DropdownMenuItem variant={item.destructive ? 'destructive' : 'default'} disabled={item.disabled} onSelect={item.onSelect}>
      <item.icon />
      {item.label}
      {item.keys && <DropdownMenuShortcut>{shortcutLabel(item.keys)}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  )
}

const SEGMENT_BUTTON =
  '-mx-1 flex h-6 min-w-0 items-center rounded-md px-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground'

/** A part of the path. `name`: the last one, what is open, with the whole path for its tooltip (`partial`: folders before it are not shown). */
function Segment({ segment, name }: { segment: PathSegment; name?: { path: string; partial: boolean } }) {
  const look = name ? 'shrink font-medium text-foreground' : 'shrink-0 text-muted-foreground'
  const label = name ? <MiddleText text={segment.label} tooltip={name.path} always={name.partial} /> : segment.label
  const { files } = segment
  if (typeof files === 'function' || files?.length) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(SEGMENT_BUTTON, look)}>
            {label}
          </button>
        </DropdownMenuTrigger>
        {/* Mounted as the menu opens: a folder is listed then. */}
        <PathMenu>
          <FolderFiles files={files} />
        </PathMenu>
      </DropdownMenu>
    )
  }
  if (segment.onSelect) {
    return (
      <button type="button" aria-label={segment.actionLabel} className={cn(SEGMENT_BUTTON, look)} onClick={segment.onSelect}>
        {label}
      </button>
    )
  }
  return name ? <h2 className={cn('flex min-w-0', look)}>{label}</h2> : <span className={look}>{label}</span>
}
