import { useCallback, useEffect, useState } from 'react'
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import type { GitFileStatus } from '../../changes/shared'
import type { DirEntry } from '../shared'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { cn } from '@/lib/utils'
import { STATUS_LETTER, STATUS_TONE } from '../../changes/renderer'
import { projectFilesClient } from './client'
import { PROJECT_FILE_DRAG_TYPE } from './drag'
import { errorMessage } from '@/lib/errors'

/** Lazily loaded folder tree of the session's folder, with git status letters on changed files. */
export function FileTree({
  sessionId,
  changes,
  selected,
  onSelect
}: {
  sessionId: string
  /** Uncommitted files by path; also reloads open folders when it changes. */
  changes: Map<string, GitFileStatus>
  selected: string | null
  onSelect: (path: string) => void
}) {
  const [entries, setEntries] = useState<Map<string, DirEntry[]>>(() => new Map())
  const [open, setOpen] = useState<Set<string>>(() => new Set(['']))
  const [error, setError] = useState('')

  const load = useCallback(
    (dir: string) =>
      projectFilesClient.list(sessionId, dir).then(
        (list) => setEntries((prev) => new Map(prev).set(dir, list)),
        (err) => dir === '' && setError(errorMessage(err))
      ),
    [sessionId]
  )

  // Open folders are listed again whenever the uncommitted files change.
  useEffect(() => {
    for (const dir of open) void load(dir)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reload on file changes, not on expand
  }, [changes, load])

  const toggle = (dir: string) => {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(dir)) next.delete(dir)
      else {
        next.add(dir)
        void load(dir)
      }
      return next
    })
  }

  // Folders holding a changed file get a dot.
  const dirty = new Set<string>()
  for (const path of changes.keys()) {
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++) dirty.add(parts.slice(0, i).join('/'))
  }

  const rows: Array<{ entry: DirEntry; depth: number }> = []
  const walk = (dir: string, depth: number) => {
    for (const entry of entries.get(dir) ?? []) {
      rows.push({ entry, depth })
      if (entry.dir && open.has(entry.path)) walk(entry.path, depth + 1)
    }
  }
  walk('', 0)

  if (error) return <p className="p-4 text-xs text-destructive">{error}</p>

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col py-1">
        {rows.map(({ entry, depth }) => {
          const status = changes.get(entry.path)
          const expanded = open.has(entry.path)
          return (
            <button
              key={entry.path}
              type="button"
              onClick={() => (entry.dir ? toggle(entry.path) : onSelect(entry.path))}
              // Onto the composer: the file or folder goes with the message as a reference.
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(PROJECT_FILE_DRAG_TYPE, entry.path)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              className={cn(
                'flex items-center gap-1.5 py-0.5 pr-3 text-left text-xs hover:bg-muted/50',
                selected === entry.path && 'bg-muted',
                entry.ignored && 'text-muted-foreground'
              )}
              // Indentation depends on depth, which classes cannot express.
              style={{ paddingLeft: 8 + depth * 12 }}
              title={entry.path}
            >
              {entry.dir ? (
                <>
                  <ChevronRightIcon className={cn('size-3 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')} />
                  {expanded ? <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" /> : <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                </>
              ) : (
                <FileIcon className="ml-4.5 size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className={cn('min-w-0 flex-1 truncate', status && STATUS_TONE[status])}>{entry.name}</span>
              {status && <span className={cn('font-mono font-semibold', STATUS_TONE[status])}>{STATUS_LETTER[status]}</span>}
              {entry.dir && dirty.has(entry.path) && !expanded && <span className="size-1.5 rounded-full bg-warning" />}
            </button>
          )
        })}
      </div>
    </ScrollArea>
  )
}
