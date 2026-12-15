import { useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { CheckIcon, ChevronDownIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { FolderListing } from './use-folder-listings'
import { baseName, buildTree, type TreeNode } from './item-tree'
import { cn } from '@/lib/utils'

const ITEM =
  'flex h-6 max-w-56 shrink-0 cursor-default items-center gap-1.5 rounded-md px-2 text-xs outline-none select-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * The open folder item's files, in strip mode (Artifacts, Uploads): a row straight under the pills, on the same
 * background as they are and without the folder's name. It starts with a folder button, the folder
 * itself (what it holds, Attach); top-level files are buttons; each top-level folder is a chip with
 * a menu of what it holds (the folder itself first, sub-folders as submenus), and the chip holding
 * the open file reads `dir / file`. One tab stop: ← → move, ↵ / Space / ↓ open a chip's menu,
 * ↑ goes back to the pills.
 */
export function ItemFileStrip({
  title,
  listing,
  open: file,
  onOpen: onOpenFile,
  onUp
}: {
  /** The folder's title, for the row's accessible name. */
  title: string
  listing: FolderListing
  /** What the folder shows: a file or folder inside it, "" for the folder itself. */
  open: string | null
  /** Opens a file or folder inside it, or the folder itself (""). */
  onOpen: (path: string) => void
  /** ↑: back to the pills. */
  onUp: () => void
}) {
  const nodes = useMemo(() => (listing.entries ? buildTree(listing.entries) : []), [listing.entries])
  const items = useRef<Array<HTMLButtonElement | null>>([])
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  const holding = (node: TreeNode) => !!file && (file === node.entry.path || file.startsWith(`${node.entry.path}/`))
  // Button 0 is the folder itself, then one per node.
  const openIndex = nodes.findIndex(holding) + 1
  const tabStop = focusIndex !== null && focusIndex <= nodes.length ? focusIndex : openIndex

  const focus = (index: number) => {
    if (index < 0 || index > nodes.length) return
    setFocusIndex(index)
    items.current[index]?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = items.current.findIndex((el) => el === e.target)
    if (index < 0) return
    let handled = true
    if (e.key === 'ArrowRight') focus(index + 1)
    else if (e.key === 'ArrowLeft') focus(index - 1)
    else if (e.key === 'Home') focus(0)
    else if (e.key === 'End') focus(nodes.length)
    else if (e.key === 'ArrowUp') onUp()
    else handled = false
    if (handled) e.preventDefault()
  }

  return (
    <div
      data-item-files
      role="toolbar"
      aria-label={`Files of ${title}`}
      className="scrollbar-none flex h-8.5 shrink-0 items-center gap-1 overflow-x-auto border-b px-2"
      onKeyDown={onKeyDown}
    >
      <button
        ref={(el) => {
          items.current[0] = el
        }}
        type="button"
        tabIndex={tabStop === 0 ? 0 : -1}
        aria-label={title}
        aria-current={file === '' ? 'page' : undefined}
        onFocus={() => setFocusIndex(0)}
        onClick={() => onOpenFile('')}
        className={cn(ITEM, file === '' ? 'bg-muted hover:bg-muted' : 'text-muted-foreground hover:text-foreground')}
      >
        {file === '' ? <FolderOpenIcon className="size-3.5 shrink-0" /> : <FolderIcon className="size-3.5 shrink-0" />}
      </button>
      {listing.error ? (
        <span className="truncate px-1 text-xs text-destructive">{listing.error}</span>
      ) : !listing.entries ? (
        <Spinner className="mx-1 size-3" />
      ) : !nodes.length ? (
        <span className="px-1 text-xs text-muted-foreground">Empty folder</span>
      ) : (
        nodes.map((node, i) => {
          const ref = (el: HTMLButtonElement | null) => {
            items.current[i + 1] = el
          }
          const tabIndex = i + 1 === tabStop ? 0 : -1
          const onFocus = () => setFocusIndex(i + 1)
          const open = holding(node)
          if (node.entry.type === 'file') {
            return (
              <button
                key={node.entry.path}
                ref={ref}
                type="button"
                tabIndex={tabIndex}
                aria-current={open ? 'page' : undefined}
                onFocus={onFocus}
                onClick={() => onOpenFile(node.entry.path)}
                className={cn(ITEM, open ? 'bg-muted font-medium hover:bg-muted' : 'text-muted-foreground hover:text-foreground')}
              >
                <FileTypeIcon file={node.entry.path} className="size-3.5 shrink-0" />
                <span className="min-w-0 truncate">{baseName(node.entry.path)}</span>
              </button>
            )
          }
          return (
            <DropdownMenu key={node.entry.path}>
              <DropdownMenuTrigger asChild>
                <button
                  ref={ref}
                  type="button"
                  tabIndex={tabIndex}
                  aria-label={open && file && file !== node.entry.path ? file : undefined}
                  onFocus={onFocus}
                  className={cn(ITEM, open ? 'bg-muted font-medium hover:bg-muted' : 'text-muted-foreground hover:text-foreground')}
                >
                  <FolderIcon className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">{open && file && file !== node.entry.path ? chipLabel(node.entry.path, file) : baseName(node.entry.path)}</span>
                  <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                <FolderItems dir={node.entry.path} nodes={node.children} file={file} onOpenFile={onOpenFile} />
              </DropdownMenuContent>
            </DropdownMenu>
          )
        })
      )}
    </div>
  )
}

/** "screens / login.png", or "screens / … / x.png" deeper down. */
function chipLabel(dir: string, file: string): string {
  const inner = file.slice(dir.length + 1).split('/')
  return inner.length === 1 ? `${baseName(dir)} / ${inner[0]}` : `${baseName(dir)} / … / ${inner.at(-1)}`
}

/** A folder's contents as menu items, sub-folders as submenus, after the folder itself. */
function FolderItems({ dir, nodes, file, onOpenFile }: { dir: string; nodes: TreeNode[]; file: string | null; onOpenFile: (path: string) => void }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => onOpenFile(dir)}>
        <FolderOpenIcon />
        <span className="min-w-0 flex-1 truncate">{baseName(dir)}</span>
        {dir === file && <CheckIcon className="ml-auto" />}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {nodes.length ? <FolderEntries nodes={nodes} file={file} onOpenFile={onOpenFile} /> : <DropdownMenuItem disabled>Empty folder</DropdownMenuItem>}
    </>
  )
}

function FolderEntries({ nodes, file, onOpenFile }: { nodes: TreeNode[]; file: string | null; onOpenFile: (path: string) => void }) {
  return nodes.map(({ entry, children }) =>
    entry.type === 'dir' ? (
      <DropdownMenuSub key={entry.path}>
        <DropdownMenuSubTrigger>
          <FolderIcon />
          {baseName(entry.path)}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="min-w-44">
          <FolderItems dir={entry.path} nodes={children} file={file} onOpenFile={onOpenFile} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ) : (
      <DropdownMenuItem key={entry.path} onSelect={() => onOpenFile(entry.path)}>
        <FileTypeIcon file={entry.path} />
        <span className="min-w-0 flex-1 truncate">{baseName(entry.path)}</span>
        {entry.path === file && <CheckIcon className="ml-auto" />}
      </DropdownMenuItem>
    )
  )
}
