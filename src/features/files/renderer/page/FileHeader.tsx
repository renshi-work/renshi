import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, CodeIcon, EllipsisIcon, MessageSquareTextIcon, PaperclipIcon } from 'lucide-react'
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
import { ToolbarButton } from '@/components/ToolbarButton'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import type { PageHeaderProps, PageMenuItem, PathFile, PathSegment } from './types'

/**
 * The header of an open file: its path, what its state adds after the name (`status`: the Save chip), then the icons,
 * in one order everywhere: view source, comments, attach, ⋯. Above a folder or an app it is the same without the
 * file's own icons.
 */
export function FileHeader({
  path,
  leading,
  onBack,
  actions,
  attached,
  onAttach,
  menu,
  status,
  source,
  comments
}: PageHeaderProps & {
  status?: ReactNode
  /** Markdown and CSV: their source shows in place of the page or table. */
  source?: { shown: boolean; onToggle: () => void }
  comments?: { open: number; shown: boolean; onToggle: () => void }
}) {
  const groups = menu.filter((group) => group.length > 0)
  const shown = onBack ? path.slice(-1) : path
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {onBack && (
          <Button variant="ghost" size="icon-sm" className="-ml-1" onClick={onBack} aria-label="Back to the list">
            <ArrowLeftIcon className="size-3.5" />
          </Button>
        )}
        {leading}
        <nav aria-label="Path" className="flex min-w-0 items-center gap-1.5 text-2sm">
          {shown.map((segment, i) => (
            <Fragment key={i}>
              {i > 0 && <ChevronRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />}
              <Segment segment={segment} last={i === shown.length - 1} />
            </Fragment>
          ))}
        </nav>
        {status}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions && <span className="mr-1 flex items-center gap-1.5">{actions}</span>}
        {source && (
          <ToolbarButton side="bottom" tooltip="View source" aria-label="View source" aria-pressed={source.shown} className={PRESSED} onClick={source.onToggle}>
            <CodeIcon className="size-3.5" />
          </ToolbarButton>
        )}
        {comments && (
          <ToolbarButton
            side="bottom"
            tooltip="Comments"
            size="sm"
            aria-label={comments.open ? `Comments, ${comments.open} open` : 'Comments'}
            aria-pressed={comments.shown}
            className={cn(PRESSED, comments.open ? 'gap-1.5 px-1.5' : 'w-7 px-0')}
            onClick={comments.onToggle}
          >
            <MessageSquareTextIcon className="size-3.5" />
            {comments.open > 0 && <span className="tabular-nums">{comments.open}</span>}
          </ToolbarButton>
        )}
        <ToolbarButton
          side="bottom"
          tooltip={attached ? 'Attached to the chat' : 'Attach to the chat'}
          aria-label={attached ? 'Attached to the chat' : 'Attach to the chat'}
          aria-pressed={attached}
          className={PRESSED}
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
            <DropdownMenuContent align="end" className="w-54">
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
  if (!listed.length) return <p className="px-2 py-1.5 text-xs text-muted-foreground">No files</p>
  return listed.map((file) => (
    <DropdownMenuItem key={file.label} onSelect={file.onSelect}>
      <FileTypeIcon file={file.label} />
      <span className="min-w-0 flex-1 truncate">{file.label}</span>
      {file.current && <CheckIcon aria-label="Open" className="ml-auto" />}
    </DropdownMenuItem>
  ))
}

const PRESSED = 'aria-pressed:bg-muted'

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
  '-mx-1 h-6 min-w-0 truncate rounded-md px-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground'

function Segment({ segment, last }: { segment: PathSegment; last: boolean }) {
  const tone = last ? 'font-medium text-foreground' : 'text-muted-foreground'
  // A long folder gives way before the file's name does.
  const shrink = last ? 'shrink' : 'shrink-4'
  const { files } = segment
  if (typeof files === 'function' || files?.length) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(SEGMENT_BUTTON, tone, shrink)}>
            {segment.label}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-58">
          {/* Mounted as the menu opens: a folder is listed then. */}
          <FolderFiles files={files} />
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  if (segment.onSelect) {
    return (
      <button type="button" aria-label={segment.actionLabel} className={cn(SEGMENT_BUTTON, tone, shrink)} onClick={segment.onSelect}>
        {segment.label}
      </button>
    )
  }
  return last ? <h2 className={cn('min-w-0 truncate', tone)}>{segment.label}</h2> : <span className={cn('min-w-0 truncate', tone, shrink)}>{segment.label}</span>
}
