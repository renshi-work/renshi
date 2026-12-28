import { useEffect, useRef, useState, type ClipboardEvent } from 'react'
import { ChevronsDownUpIcon, FilePlusIcon, FolderIcon, FolderPlusIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { FoundFiles } from '../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ignore, report } from '@/lib/report'
import { pastedFiles } from '../../files/renderer'
import { baseName, FoundName, HideListButton, TreeMenu, type NameEditing } from '@/workspace/list-tab'
import { nearestKept } from '@/workspace/list-tab/tree-keys'
import { projectFilesClient } from './client'
import type { FileStates } from './file-marks'
import { createFolder, fileRows, pasteFolder, withDraft, type FileRow } from './file-rows'
import { FileTree } from './FileTree'
import type { useFolders } from './use-folders'
import type { DraftEditing, FocusRequest } from './use-entry-actions'
import { FolderItems } from './FileMenu'

/** How long typing rests before the files are searched. */
const SEARCH_MS = 80

/**
 * The Files list: its header (the search field, + for a new file or folder, Collapse all, where the list sits) over the session's folder as a tree,
 * or, while something is searched, the files found as a flat list. The folders open stay so while another tab shows.
 * Without `onCreate`, `onRename` and `onDelete` it is read-only: no +, and no New, Rename or Delete in the menus.
 */
export function FileList({
  stacked,
  states,
  folders,
  selected,
  shownFolder,
  editing,
  draft,
  focus,
  onSelect,
  ...menu
}: {
  /** The list fills a narrow tab: it has no other place, so no hide button. */
  stacked: boolean
  states: FileStates
  /** The session's folder as listed (the tab's `useFolders`). */
  folders: ReturnType<typeof useFolders>
  selected: string | null
  /** A folder to open and go to (the path's menus); a new object per request. */
  shownFolder: { folder: string } | null
  /** The name field open on a row of the list. */
  editing: { path: string; field: NameEditing } | null
  /** The file or folder being made, named in its row. */
  draft: DraftEditing | null
  /** A row to give the keyboard to once it is listed. */
  focus: FocusRequest | null
  onSelect: (path: string) => void
  onRename?: (path: string, folder: boolean) => void
  onDelete?: (path: string, folder: boolean) => void
  onCreate?: (parent: string, kind: 'file' | 'folder') => void
  /** Copy (a row's menu, Mod+C on a row): the file or folder on the system's clipboard. */
  onCopy: (path: string) => void
  /** Paste (a menu, Mod+V): files copied elsewhere (absolute paths) copied into `folder`. Left out with New: read-only. */
  onPaste?: (folder: string, sources: string[]) => void
  sessionId: string
  chatId: ChatId
  cwd: string
  onShowDiff: (path: string) => void
}) {
  const { sessionId } = menu
  const [query, setQuery] = useState('')
  const found = useFound(sessionId, query, states.changes)
  const field = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const searching = !!query.trim()

  // The tree shows it, and has the keyboard there.
  const [goneTo, setGoneTo] = useState<typeof shownFolder>(null)
  if (shownFolder !== goneTo) {
    setGoneTo(shownFolder)
    if (shownFolder && query) setQuery('')
  }
  const listed = !!shownFolder && folders.listed.has(shownFolder.folder)
  useEffect(() => {
    if (!listed || !shownFolder) return
    const row = root.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(shownFolder.folder)}"]`)
    row?.focus()
    row?.scrollIntoView({ block: 'nearest' })
  }, [shownFolder, listed])

  const clear = () => {
    setQuery('')
    field.current?.focus()
  }
  const rows = searching ? foundRows(found?.files ?? [], states) : withDraft(fileRows(folders.listed, folders.open, states.changes), draft)
  useFocusRequest(root, rows, focus)
  const error = !searching && folders.error
  const empty = !searching && !rows.length && folders.listed.has('')
  // The row with the keyboard: + makes the new entry in it (a folder) or beside it (a file).
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const { onCreate, onCopy, onPaste } = menu
  const createHere = (kind: 'file' | 'folder') => onCreate?.(createFolder(rows, focusKey, selected), kind)
  const blankMenu = searching || !onCreate || !onPaste ? undefined : <FolderItems onCreate={(kind) => onCreate('', kind)} onPaste={(sources) => onPaste('', sources)} />

  /** The row an event happened on, unless it was in a text field (the search, a name typed): those keep their own copy and paste. */
  const rowOf = (target: EventTarget): FileRow | null | undefined => {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)) return undefined
    const key = target instanceof Element ? target.closest<HTMLElement>('[data-key]')?.dataset.key : undefined
    return rows.find((r) => r.key === key && !r.draft) ?? null
  }
  // Mod+C / Mod+V are the Edit menu's roles: they reach the element with the keyboard as copy and paste events.
  const copyRow = (e: ClipboardEvent<HTMLDivElement>) => {
    const row = rowOf(e.target)
    if (!row || row.deleted || editing?.path === row.key || !window.getSelection()?.isCollapsed) return
    e.preventDefault()
    onCopy(row.key)
  }
  const pasteHere = (e: ClipboardEvent<HTMLDivElement>) => {
    const row = rowOf(e.target)
    if (!onPaste || row === undefined || searching || editing || draft) return
    const given = pastedFiles(e.clipboardData)
    if (!given) return
    e.preventDefault()
    const folder = pasteFolder(rows, row?.key)
    report(
      given.then((files) => onPaste(folder, files.flatMap((file) => ('path' in file ? [file.path] : [])))),
      'Could not paste'
    )
  }

  return (
    // The room under the rows takes the keyboard when pressed, so Mod+V there pastes at the top.
    <div ref={root} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none" onCopy={copyRow} onPaste={pasteHere}>
      <div className="flex shrink-0 items-center gap-0.5 pt-2 pr-1.5 pb-1 pl-2">
        <InputGroup className="mr-0.5 h-7 min-w-0 flex-1">
          <InputGroupAddon>
            <SearchIcon className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            ref={field}
            aria-label="Search files"
            placeholder="Search files"
            spellCheck={false}
            textSize="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') root.current?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus()
              else if (e.key === 'Enter' && searching && rows[0] && !rows[0].deleted) onSelect(rows[0].key)
              else if (e.key === 'Escape' && query) clear()
              else return
              e.preventDefault()
              e.stopPropagation()
            }}
          />
          {query && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear the search" onClick={clear}>
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        {onCreate && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="quiet" size="icon-sm" className="w-6.5" aria-label="New file or folder" disabled={searching}>
                    <PlusIcon className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">New file or folder</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onSelect={() => createHere('file')}>
                <FilePlusIcon />
                New file
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => createHere('folder')}>
                <FolderPlusIcon />
                New folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="quiet"
              size="icon-sm"
              className="w-6.5"
              aria-label="Collapse all folders"
              disabled={searching}
              onClick={folders.collapseAll}
            >
              <ChevronsDownUpIcon className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Collapse all folders</TooltipContent>
        </Tooltip>
        {!stacked && <HideListButton list="files" />}
      </div>
      {error ? (
        <p className="p-4 text-xs text-destructive">{error}</p>
      ) : empty ? (
        <TreeMenu menuOf={() => null} blankMenu={blankMenu}>
          {() => (
            <div className="flex min-h-0 flex-1 flex-col">
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <FolderIcon />
                  </EmptyMedia>
                  <EmptyTitle>No files yet</EmptyTitle>
                </EmptyHeader>
              </Empty>
            </div>
          )}
        </TreeMenu>
      ) : (
        <FileTree
          label={searching ? 'Files found' : 'Files'}
          rows={rows}
          states={states}
          selected={selected}
          nameOf={searching ? (row) => <FoundName path={row.key} query={query} /> : undefined}
          note={!searching || !found ? undefined : !found.files.length ? 'No files found' : found.more ? `The first ${found.files.length} files` : undefined}
          editing={editing}
          draft={searching ? null : draft}
          blankMenu={blankMenu}
          onSelect={onSelect}
          onFocusKey={setFocusKey}
          onFold={folders.fold}
          {...menu}
        />
      )}
    </div>
  )
}

/** How long a row asked for may take to be listed. */
const FOCUS_MS = 3000

/**
 * Gives the keyboard to the row `request` names once the list has it (a rename lists the folder again), unless the user
 * went elsewhere meanwhile. A `nearest` request (a deletion) waits for its row to go or be struck, then takes its
 * neighbour or the struck row.
 */
function useFocusRequest(root: { current: HTMLElement | null }, rows: FileRow[], request: FocusRequest | null) {
  const handled = useRef(0)
  const since = useRef({ n: 0, at: 0 })
  const order = useRef<string[]>([])
  useEffect(() => {
    const keys = rows.map((r) => r.key)
    const before = order.current
    order.current = keys
    if (!request || request.n === handled.current) return
    if (since.current.n !== request.n) since.current = { n: request.n, at: Date.now() }
    if (Date.now() - since.current.at > FOCUS_MS) {
      handled.current = request.n
      return
    }
    const row = rows.find((r) => r.key === request.path)
    let key: string | undefined
    if (row && (!request.nearest || row.deleted)) key = row.key
    else if (!row && request.nearest) key = nearestKept(before.includes(request.path) ? before : keys, request.path, keys)
    if (!key) return
    handled.current = request.n
    const now = document.activeElement
    if (now && now !== document.body && !root.current?.contains(now)) return
    const element = root.current?.querySelector<HTMLElement>(`[role="treeitem"][data-key="${CSS.escape(key)}"]`)
    element?.focus()
    element?.scrollIntoView({ block: 'nearest' })
  }, [root, rows, request])
}

/** The files found for `query`, the last ones kept until the new ones arrive; null before any. Searched again when the files change. */
function useFound(sessionId: string, query: string, version: unknown): FoundFiles | null {
  const [found, setFound] = useState<FoundFiles | null>(null)
  const text = query.trim()
  if (!text && found) setFound(null)
  useEffect(() => {
    if (!text) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      projectFilesClient.find(sessionId, text).then((files) => !cancelled && setFound(files), ignore)
    }, SEARCH_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [sessionId, text, version])
  return found
}

const foundRows = (files: string[], { changes }: FileStates): FileRow[] =>
  files.map((path) => ({
    key: path,
    entry: { name: baseName(path), path, dir: false },
    name: baseName(path),
    level: 1,
    parent: null,
    deleted: changes.get(path) === 'deleted'
  }))
