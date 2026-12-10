import { useMemo, useState } from 'react'
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import type { TestCase } from '../shared'
import { Checkbox } from '@renshi/design/components/checkbox'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { TestLastResult } from './TestLastResult'
import { displayTitle, LAST_RESULT_LABELS, lastResultOf, testFolderTree, type latestResults, type TestFolderNode } from './lib'
import { cn } from '@/lib/utils'

/**
 * The tests as a folder tree, each test as its plain title with what it last did. Folders start
 * closed (a lone top-level folder opens itself); everything opens while a search or filter narrows
 * the list. A click opens the test next to the list; the checkboxes only show on hover, or everywhere once something
 * is ticked.
 */
export function TestCaseList({
  tests,
  latest,
  selected,
  active,
  expandAll,
  onOpen,
  onToggle
}: {
  tests: TestCase[]
  latest: ReturnType<typeof latestResults>
  selected: Set<string>
  /** The test open next to the list. */
  active: string | null
  /** Show every folder open, e.g. while searching. */
  expandAll: boolean
  onOpen: (id: string) => void
  onToggle: (ids: string[], on: boolean) => void
}) {
  const tree = useMemo(() => testFolderTree(tests), [tests])
  const [toggled, setToggled] = useState<Set<string>>(() => new Set())
  const lone = !tree.tests.length && tree.folders.length === 1 ? tree.folders[0].path : null
  const isOpen = (path: string) => expandAll || toggled.has(path) !== (path === lone)
  const toggleFolder = (path: string) =>
    setToggled((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  const ctx: TreeContext = { latest, selected, active, selecting: selected.size > 0, isOpen, toggleFolder, onOpen, onToggle }

  return (
    <ScrollArea className="min-h-0 flex-1">
      {/* No intrinsic width, so titles truncate at the rail's (see ListDetail). */}
      <div className="flex flex-col px-1.5 py-1 contain-inline-size">
        <FolderChildren node={tree} ctx={ctx} />
      </div>
    </ScrollArea>
  )
}

interface TreeContext {
  latest: ReturnType<typeof latestResults>
  selected: Set<string>
  active: string | null
  selecting: boolean
  isOpen: (path: string) => boolean
  toggleFolder: (path: string) => void
  onOpen: (id: string) => void
  onToggle: (ids: string[], on: boolean) => void
}

/** A folder's subfolders, then its own tests. */
function FolderChildren({ node, ctx }: { node: TestFolderNode; ctx: TreeContext }) {
  return (
    <>
      {node.folders.map((folder) => (
        <FolderRow key={folder.path} folder={folder} ctx={ctx} />
      ))}
      {node.tests.map((t) => (
        <TestRow
          key={t.id}
          test={t}
          result={lastResultOf(t, ctx.latest)}
          checked={ctx.selected.has(t.id)}
          active={ctx.active === t.id}
          selecting={ctx.selecting}
          onOpen={() => ctx.onOpen(t.id)}
          onCheck={(on) => ctx.onToggle([t.id], on)}
        />
      ))}
    </>
  )
}

function FolderRow({ folder, ctx }: { folder: TestFolderNode; ctx: TreeContext }) {
  const open = ctx.isOpen(folder.path)
  const ids = folder.all.map((t) => t.id)
  const count = ids.filter((id) => ctx.selected.has(id)).length
  const failing = folder.all.filter((t) => lastResultOf(t, ctx.latest) === 'failed').length
  return (
    <div className="flex flex-col">
      <div className="group/folder flex h-7 items-center gap-2 rounded-md px-1.5 text-xs hover:bg-muted/50">
        <Checkbox
          aria-label={`Select the tests in ${folder.name}`}
          checked={count === ids.length ? true : count ? 'indeterminate' : false}
          onCheckedChange={(on) => ctx.onToggle(ids, on === true)}
          className={cn('transition-opacity', !ctx.selecting && 'opacity-0 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100')}
        />
        <button
          type="button"
          onClick={() => ctx.toggleFolder(folder.path)}
          aria-expanded={open}
          className="flex h-full min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon className={cn('size-3 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          {open ? (
            <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 truncate">{folder.name}</span>
        </button>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {failing > 0 && <span className="text-destructive">{failing} failed · </span>}
          {folder.all.length}
        </span>
      </div>
      {/* Children sit one step in, along a guide line under the folder's chevron. */}
      {open && (
        <div className="ml-8 flex flex-col border-l pl-1">
          <FolderChildren node={folder} ctx={ctx} />
        </div>
      )}
    </div>
  )
}

function TestRow({
  test,
  result,
  checked,
  active,
  selecting,
  onOpen,
  onCheck
}: {
  test: TestCase
  result: ReturnType<typeof lastResultOf>
  checked: boolean
  active: boolean
  selecting: boolean
  onOpen: () => void
  onCheck: (on: boolean) => void
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={active || undefined}
      onClick={() => (selecting ? onCheck(!checked) : onOpen())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen()
        else if (e.key === ' ') onCheck(!checked)
        else return
        e.preventDefault()
      }}
      className={cn(
        'group/test flex h-7 items-center gap-2 rounded-md px-1.5 text-xs outline-none hover:bg-muted/50 focus-visible:bg-muted/50',
        checked && 'bg-muted/40',
        active && 'bg-muted hover:bg-muted',
        result === 'skipped' && 'text-muted-foreground'
      )}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={(on) => onCheck(on === true)}
        onClick={(e) => e.stopPropagation()}
        aria-label={`Select ${displayTitle(test)}`}
        className={cn('transition-opacity', !selecting && !checked && 'opacity-0 group-focus-within/test:opacity-100 group-hover/test:opacity-100')}
      />
      <span className="min-w-0 flex-1 truncate">
        {displayTitle(test)}
      </span>
      <span className="flex shrink-0 items-center" title={LAST_RESULT_LABELS[result]}>
        <TestLastResult result={result} />
      </span>
    </div>
  )
}
