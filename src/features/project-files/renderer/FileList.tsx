import { useEffect, useRef, useState } from 'react'
import { ChevronsDownUpIcon, FolderIcon, SearchIcon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { FoundFiles } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ignore } from '@/lib/report'
import { baseName, ListLayoutMenu } from '@/workspace/list-tab'
import { projectFilesClient } from './client'
import type { FileStates } from './file-marks'
import { fileRows, foundParts, type FileRow, type TextPart } from './file-rows'
import { FileTree } from './FileTree'
import { useFolders } from './use-folders'

/** How long typing rests before the files are searched. */
const SEARCH_MS = 80

/**
 * The Files list: its header (the search field, Collapse all, where the list sits) over the session's folder as a tree,
 * or, while something is searched, the files found as a flat list. The folders open stay so while another tab shows.
 */
export function FileList({
  stacked,
  states,
  selected,
  shownFolder,
  onSelect,
  ...menu
}: {
  /** The list fills a narrow tab: it has no other place, so no layout menu. */
  stacked: boolean
  states: FileStates
  selected: string | null
  /** A folder to open and go to (the path's menus); a new object per request. */
  shownFolder: { folder: string } | null
  onSelect: (path: string) => void
  sessionId: string
  chatId: ChatId
  cwd: string
  onShowDiff: (path: string) => void
}) {
  const { sessionId } = menu
  const folders = useFolders(sessionId, states.changes, selected, shownFolder)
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
  const rows = searching ? foundRows(found?.files ?? [], states) : fileRows(folders.listed, folders.open, states.changes)
  const error = !searching && folders.error
  const empty = !searching && !rows.length && folders.listed.has('')

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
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
            className="text-2sm md:text-2sm"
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="w-6.5 text-muted-foreground"
              aria-label="Collapse all folders"
              disabled={searching}
              onClick={folders.collapseAll}
            >
              <ChevronsDownUpIcon className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Collapse all folders</TooltipContent>
        </Tooltip>
        {!stacked && <ListLayoutMenu list="files" />}
      </div>
      {error ? (
        <p className="p-4 text-xs text-destructive">{error}</p>
      ) : empty ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderIcon />
            </EmptyMedia>
            <EmptyTitle>No files yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <FileTree
          label={searching ? 'Files found' : 'Files'}
          rows={rows}
          states={states}
          selected={selected}
          nameOf={searching ? (row) => <FoundName path={row.key} query={query} /> : undefined}
          note={!searching || !found ? undefined : !found.files.length ? 'No files found' : found.more ? `The first ${found.files.length} files` : undefined}
          onSelect={onSelect}
          onFold={folders.fold}
          {...menu}
        />
      )}
    </div>
  )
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

/** A file found: its name, then its folder, what matches in bold. */
function FoundName({ path, query }: { path: string; query: string }) {
  const { name, folder } = foundParts(path, query)
  return (
    <>
      <Parts parts={name} />
      {folder.length > 0 && (
        <span className="ml-2 text-xs text-muted-foreground">
          <Parts parts={folder} />
        </span>
      )}
    </>
  )
}

const Parts = ({ parts }: { parts: TextPart[] }) =>
  parts.map((part, i) =>
    part.hit ? (
      <span key={i} className="font-semibold">
        {part.text}
      </span>
    ) : (
      part.text
    )
  )
