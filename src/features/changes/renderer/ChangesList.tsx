import { useState } from 'react'
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import type { GitFile } from '../shared'
import { Checkbox } from '@renshi/design/components/checkbox'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { cn } from '@/lib/utils'
import { changeRows, type ChangeRow } from './change-rows'
import type { ChangesLayout } from './changes-view'
import { STATUS_LETTER, STATUS_TONE, splitPath } from './lib'

/** The files that go in the next commit (the Uncommitted view's checkboxes). */
export interface Inclusion {
  excluded: ReadonlySet<string>
  onInclude: (paths: string[], on: boolean) => void
}

/** The changed files, one row each by path, or under their folders. */
export function ChangesList({
  files,
  layout,
  selected,
  onSelect,
  inclusion
}: {
  files: GitFile[]
  layout: ChangesLayout
  selected: string | undefined
  onSelect: (path: string) => void
  /** Set when the files can be ticked. */
  inclusion?: Inclusion
}) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (path: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (!next.delete(path)) next.add(path)
      return next
    })
  const fileRow = (file: GitFile, name: string, place: { dir?: string; depth?: number }) => (
    <FileRow key={file.path} file={file} name={name} {...place} active={file.path === selected} onSelect={() => onSelect(file.path)} inclusion={inclusion} />
  )
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col py-1">
        {layout === 'flat'
          ? files.map((file) => {
              const { dir, name } = splitPath(file.path)
              return fileRow(file, name, { dir })
            })
          : changeRows(files, closed).map((row) =>
              row.kind === 'file' ? (
                fileRow(row.file, row.name, { depth: row.depth })
              ) : (
                <FolderRow key={`${row.path}/`} row={row} onToggle={() => toggle(row.path)} inclusion={inclusion} />
              )
            )}
      </div>
    </ScrollArea>
  )
}

// Indentation depends on depth, which classes cannot express.
const indent = (depth: number) => depth * 12

function FolderRow({ row, onToggle, inclusion }: { row: Extract<ChangeRow, { kind: 'folder' }>; onToggle: () => void; inclusion?: Inclusion }) {
  const Icon = row.open ? FolderOpenIcon : FolderIcon
  const paths = row.files.map((f) => f.path)
  const included = inclusion && paths.filter((p) => !inclusion.excluded.has(p)).length
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={row.open}
      onClick={onToggle}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onToggle()}
      className="flex items-center gap-2 px-3 py-1 text-xs hover:bg-muted/50"
      title={row.path}
    >
      {inclusion && (
        <Checkbox
          checked={included === paths.length ? true : included ? 'indeterminate' : false}
          onCheckedChange={(on) => inclusion.onInclude(paths, on === true)}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Include ${row.path}`}
        />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-1.5" style={{ paddingLeft: indent(row.depth) }}>
        <ChevronRightIcon className={cn('size-3 shrink-0 text-muted-foreground transition-transform', row.open && 'rotate-90')} />
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{row.name}</span>
      </span>
    </div>
  )
}

function FileRow({
  file,
  name,
  dir,
  depth,
  active,
  onSelect,
  inclusion
}: {
  file: GitFile
  name: string
  /** Its folder, after its name (the flat list). */
  dir?: string
  /** How deep it is in the folder view. */
  depth?: number
  active: boolean
  onSelect: () => void
  inclusion?: Inclusion
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
      className={cn('flex items-center gap-2 px-3 py-1 text-xs hover:bg-muted/50', active && 'bg-muted')}
      title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
    >
      {inclusion && (
        <Checkbox
          checked={!inclusion.excluded.has(file.path)}
          onCheckedChange={(on) => inclusion.onInclude([file.path], on === true)}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Include ${file.path}`}
        />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2" style={{ paddingLeft: depth ? indent(depth) : undefined }}>
        {/* In the folder view the letter stands under the folders' icons. */}
        <span className={cn('w-3 shrink-0 text-center font-mono font-semibold', depth !== undefined && 'ml-4.5', STATUS_TONE[file.status])}>
          {STATUS_LETTER[file.status]}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className={cn(file.status === 'deleted' && 'line-through')}>{name}</span>
          {dir && <span className="ml-1.5 text-muted-foreground">{dir}</span>}
        </span>
      </span>
      {(file.additions !== undefined || file.deletions !== undefined) && (
        <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
          {file.additions ? <span className="text-success">+{file.additions}</span> : null}
          {file.deletions ? <span className="ml-1 text-destructive">−{file.deletions}</span> : null}
        </span>
      )}
    </div>
  )
}
