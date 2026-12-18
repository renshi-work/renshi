import { useEffect, useState } from 'react'
import { ExternalLinkIcon, FolderGit2Icon, FolderOpenIcon, GitCompareIcon, ListIcon, ListTreeIcon } from 'lucide-react'
import type { DiffRange, GitFile, GitStatus } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { changeRows } from './change-rows'
import { nothingChanged, pickView, setChangesLayout, shownView, useChangesLayout, usePickedView, viewCommit } from './changes-view'
import { ChangesList } from './ChangesList'
import { ChangesMenu } from './ChangesMenu'
import { changesClient, projectFilesClient } from './client'
import { CommitBox } from './CommitBox'
import { DiffView } from './DiffView'
import { commitPaths } from './lib'
import { useBranchChanges, useCommitFiles } from './use-branch-changes'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { report } from '@/lib/report'
import { isOpenableFile } from '../../files/shared'

const NO_CLOSED: ReadonlySet<string> = new Set()

/**
 * The session's changes: the list (the uncommitted files, everything since the branch left its target, or one commit's),
 * the selected file's diff, and under the uncommitted files the commit box.
 */
export function ChangesPanel({
  sessionId,
  status,
  targetBranch,
  selected,
  onSelect,
  commitFocus,
  projectFolder,
  startKnown,
  onChanged
}: {
  sessionId: string
  /** Undefined while loading, null outside git. */
  status: GitStatus | null | undefined
  /** The branch the user chose to compare with (`SessionMeta.targetBranch`). */
  targetBranch: string | undefined
  selected: string | null
  onSelect: (path: string | null) => void
  commitFocus: number
  /** Works in the project folder (not a separate copy): the commit button names the branch. */
  projectFolder: boolean
  /** The branch's start is on record: nothing since then means nothing changed. */
  startKnown: boolean
  onChanged: () => void
}) {
  // Files left out of the next commit; new files are included by default.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set())
  const layout = useChangesLayout()
  const uncommitted = status?.files ?? []
  const changes = useBranchChanges(sessionId, status, targetBranch)
  const picked = usePickedView(sessionId)
  const commitFiles = useCommitFiles(sessionId, picked ? viewCommit(picked.view) : null)
  const view = shownView(picked?.view, uncommitted.length, changes, !!commitFiles.error)
  const commit = viewCommit(view)
  const list: { files?: GitFile[]; error?: string } = commit ? commitFiles : view === 'all' ? (changes ?? {}) : { files: uncommitted }
  const files = list.files ?? []
  const current = files.find((f) => f.path === selected) ?? firstFile(files, layout === 'folders')

  // A picked view with nothing left to show is forgotten: it does not come back on its own later.
  const spent = picked !== undefined && picked.view !== view
  useEffect(() => {
    if (spent) pickView(sessionId, undefined)
  }, [spent, sessionId])

  // The file shown first counts as selected, so it stays when the list changes (committed, another view).
  const first = selected === null ? current?.path : undefined
  useEffect(() => {
    if (first !== undefined) onSelect(first)
  }, [first, onSelect])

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

  if (!commit && nothingChanged(uncommitted.length, changes, { startKnown, targetBranch })) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GitCompareIcon />
          </EmptyMedia>
          <EmptyTitle>No changes yet</EmptyTitle>
          <EmptyDescription>Files the agent edits show up here with their diff.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const included = uncommitted.filter((f) => !excluded.has(f.path))
  const include = (paths: string[], on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      for (const path of paths) {
        if (on) next.delete(path)
        else next.add(path)
      }
      return next
    })
  const committing = view === 'uncommitted'
  const title = committing ? 'Uncommitted' : commit ? picked?.subject : 'All changes'
  const range: DiffRange | undefined = commit ? { commit } : view === 'all' && changes?.from ? { from: changes.from } : undefined

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-72 shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-3 text-xs">
          {committing && files.length > 0 && (
            <Checkbox
              aria-label="Include every file"
              checked={included.length === files.length ? true : included.length ? 'indeterminate' : false}
              onCheckedChange={(on) => setExcluded(on === true ? new Set() : new Set(files.map((f) => f.path)))}
            />
          )}
          <span className="min-w-0 flex-1 truncate font-medium" title={commit ? title : undefined}>
            {title}
          </span>
          <div className="flex shrink-0 items-center">
            <Button
              variant="ghost"
              size="icon-xs"
              title={layout === 'flat' ? 'Show folders' : 'Show flat list'}
              onClick={() => setChangesLayout(layout === 'flat' ? 'folders' : 'flat')}
            >
              {layout === 'flat' ? <ListTreeIcon /> : <ListIcon />}
            </Button>
            <ChangesMenu sessionId={sessionId} view={view} uncommitted={uncommitted.length} changes={changes} onPick={(next) => pickView(sessionId, next)} />
          </div>
        </div>
        {list.error ? (
          <p className="flex-1 p-3 text-xs text-destructive">{list.error}</p>
        ) : !list.files ? (
          <div className="m-auto">
            <Spinner />
          </div>
        ) : !files.length ? (
          <p className="flex-1 p-3 text-xs text-muted-foreground">No files</p>
        ) : (
          <ChangesList files={files} layout={layout} selected={current?.path} onSelect={onSelect} inclusion={committing ? { excluded, onInclude: include } : undefined} />
        )}
        {/* Kept while another view shows: the message being written stays. */}
        <div className={cn(!committing && 'hidden')}>
          <CommitBox
            sessionId={sessionId}
            paths={included.flatMap(commitPaths)}
            focusKey={commitFocus}
            branch={projectFolder ? (status.branch ?? undefined) : undefined}
            onDone={onChanged}
          />
        </div>
      </div>
      {current && (
        <FileDiff
          key={`${view}:${current.path}`}
          sessionId={sessionId}
          file={current}
          range={range}
          onOpen={(path) => report(projectFilesClient.open(sessionId, path), 'Could not open the file')}
          onReveal={(path) => report(projectFilesClient.reveal(sessionId, path), 'Could not show the file')}
        />
      )}
    </div>
  )
}

/** The file at the top of the list as it is laid out. */
function firstFile(files: GitFile[], folders: boolean): GitFile | undefined {
  if (!folders) return files[0]
  const row = changeRows(files, NO_CLOSED).find((r) => r.kind === 'file')
  return row?.kind === 'file' ? row.file : undefined
}

function FileDiff({
  sessionId,
  file,
  range,
  onOpen,
  onReveal
}: {
  sessionId: string
  file: GitFile
  /** What the diff starts from; unset: the last commit. */
  range: DiffRange | undefined
  onOpen: (path: string) => void
  /** In the file manager: what Renshi never opens itself (a program, a script). */
  onReveal: (path: string) => void
}) {
  const [diff, setDiff] = useState<string | null>(null)
  const [error, setError] = useState('')
  // Reload when the file changes on disk (its line counts move) or is compared with another commit.
  const version = `${file.status}:${file.additions}:${file.deletions}:${JSON.stringify(range)}`

  useEffect(() => {
    let cancelled = false
    changesClient.diff(sessionId, file, range).then(
      (text) => !cancelled && (setDiff(text), setError('')),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the file's content and the range
  }, [sessionId, file.path, version])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.path}</span>
        {file.status !== 'deleted' &&
          (isOpenableFile(file.path) ? (
            <Button variant="ghost" size="icon-xs" title="Open with the default app" onClick={() => onOpen(file.path)}>
              <ExternalLinkIcon />
            </Button>
          ) : (
            <Button variant="ghost" size="icon-xs" title={SHOW_IN_FOLDER} onClick={() => onReveal(file.path)}>
              <FolderOpenIcon />
            </Button>
          ))}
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
