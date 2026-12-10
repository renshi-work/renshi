import { useEffect, useState } from 'react'
import { BotIcon, ExternalLinkIcon, FolderGit2Icon, GitCompareIcon } from 'lucide-react'
import type { GitFile, GitStatus } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { changesClient, projectFilesClient } from './client'
import { CommitBox } from './CommitBox'
import { DiffView } from './DiffView'
import { STATUS_LETTER, STATUS_TONE, commitPaths, splitPath } from './lib'
import { report } from '@/lib/report'

/** Uncommitted files of the session's folder, the selected file's diff, and the commit box. */
export function ChangesPanel({
  sessionId,
  status,
  touched,
  selected,
  onSelect,
  commitFocus,
  projectFolder,
  onChanged
}: {
  sessionId: string
  /** Undefined while loading, null outside git. */
  status: GitStatus | null | undefined
  /** Files the agent edited in this session. */
  touched: Set<string>
  selected: string | null
  onSelect: (path: string | null) => void
  commitFocus: number
  /** Works in the project folder (not a separate copy): the commit button names the branch. */
  projectFolder: boolean
  onChanged: () => void
}) {
  // Files left out of the next commit; new files are included by default.
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())
  const files = status?.files ?? []
  const current = files.find((f) => f.path === selected) ?? files[0] ?? null

  if (status === undefined) {
    return (
      <div className="m-auto">
        <Spinner />
      </div>
    )
  }

  if (status === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderGit2Icon />
          </EmptyMedia>
          <EmptyTitle>Not a git repository</EmptyTitle>
          <EmptyDescription>Changes are tracked for folders under git. Initialize one with git init.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  if (!files.length) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GitCompareIcon />
          </EmptyMedia>
          <EmptyTitle>No uncommitted changes</EmptyTitle>
          <EmptyDescription>Files the agent edits show up here with their diff.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const included = files.filter((f) => !excluded.has(f.path))
  const toggle = (path: string, on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      if (on) next.delete(path)
      else next.add(path)
      return next
    })
  const additions = files.reduce((n, f) => n + (f.additions ?? 0), 0)
  const deletions = files.reduce((n, f) => n + (f.deletions ?? 0), 0)

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-72 shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b px-3 py-2 text-xs text-muted-foreground">
          <Checkbox
            aria-label="Include every file"
            checked={included.length === files.length ? true : included.length ? 'indeterminate' : false}
            onCheckedChange={(on) => setExcluded(on === true ? new Set() : new Set(files.map((f) => f.path)))}
          />
          <span className="flex-1">
            {files.length} changed file{files.length === 1 ? '' : 's'}
          </span>
          <span className="text-success tabular-nums">+{additions}</span>
          <span className="text-destructive tabular-nums">−{deletions}</span>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col py-1">
            {files.map((file) => (
              <FileRow
                key={file.path}
                file={file}
                active={file.path === current?.path}
                included={!excluded.has(file.path)}
                agent={touched.has(file.path)}
                onSelect={() => onSelect(file.path)}
                onInclude={(on) => toggle(file.path, on)}
              />
            ))}
          </div>
        </ScrollArea>
        <CommitBox
          sessionId={sessionId}
          paths={included.flatMap(commitPaths)}
          focusKey={commitFocus}
          branch={projectFolder ? (status?.branch ?? undefined) : undefined}
          onDone={onChanged}
        />
      </div>
      {current && <FileDiff key={current.path} sessionId={sessionId} file={current} onOpen={(path) => report(projectFilesClient.open(sessionId, path), 'Could not open the file')} />}
    </div>
  )
}

function FileRow({
  file,
  active,
  included,
  agent,
  onSelect,
  onInclude
}: {
  file: GitFile
  active: boolean
  included: boolean
  agent: boolean
  onSelect: () => void
  onInclude: (on: boolean) => void
}) {
  const { dir, name } = splitPath(file.path)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
      className={cn('flex items-center gap-2 px-3 py-1 text-xs hover:bg-muted/50', active && 'bg-muted')}
      title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
    >
      <Checkbox checked={included} onCheckedChange={(on) => onInclude(on === true)} onClick={(e) => e.stopPropagation()} aria-label={`Include ${file.path}`} />
      <span className={cn('w-3 shrink-0 text-center font-mono font-semibold', STATUS_TONE[file.status])}>{STATUS_LETTER[file.status]}</span>
      <span className="min-w-0 flex-1 truncate">
        <span className={cn(file.status === 'deleted' && 'line-through')}>{name}</span>
        {dir && <span className="ml-1.5 text-muted-foreground">{dir}</span>}
      </span>
      {agent && <BotIcon className="size-3 shrink-0 text-muted-foreground" aria-label="Edited by the agent" />}
      {(file.additions !== undefined || file.deletions !== undefined) && (
        <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
          {file.additions ? <span className="text-success">+{file.additions}</span> : null}
          {file.deletions ? <span className="ml-1 text-destructive">−{file.deletions}</span> : null}
        </span>
      )}
    </div>
  )
}

function FileDiff({ sessionId, file, onOpen }: { sessionId: string; file: GitFile; onOpen: (path: string) => void }) {
  const [diff, setDiff] = useState<string | null>(null)
  const [error, setError] = useState('')
  // Reload when the file changes on disk (its line counts move).
  const version = `${file.status}:${file.additions}:${file.deletions}`

  useEffect(() => {
    let cancelled = false
    changesClient.diff(sessionId, file).then(
      (text) => !cancelled && (setDiff(text), setError('')),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the file's content
  }, [sessionId, file.path, version])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.path}</span>
        {file.status !== 'deleted' && (
          <Button variant="ghost" size="icon-xs" title="Open with the default app" onClick={() => onOpen(file.path)}>
            <ExternalLinkIcon />
          </Button>
        )}
      </div>
      {error ? (
        <p className="p-4 text-xs text-destructive">{error}</p>
      ) : diff === null ? (
        <div className="m-auto">
          <Spinner />
        </div>
      ) : (
        <DiffView diff={diff} />
      )}
    </div>
  )
}
