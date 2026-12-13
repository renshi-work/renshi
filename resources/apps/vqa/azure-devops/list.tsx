import { Fragment, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Button, cn, Spinner, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ChevronRightIcon } from 'lucide-react'
import { ado } from './data'
import { ancestorsOf, groupItems, indent, narrowed, shortcutKey, treeLines, type ItemGroup, type TreeRow } from './listing'
import { asAdoError, PersonMark, StateMark, TypeMark, usePersonName } from './parts'
import { FoldButton, FoldSpace, ItemRow, type RowEnd, type RowFold, type RowPlace } from './row'
import { useApp, useOpenItem } from './shared'
import type { Grouping, Page, Query, WorkItem } from './types'

/** A part of a list: a state, a sprint, what was opened lately. */
export interface Section {
  id: string
  head?: ReactNode
  items: WorkItem[]
  foot?: ReactNode
  /** Its rows show their state, whatever the list says. */
  state?: boolean
  /** Its own handlers and looks: the backlog's drops. */
  attrs?: HTMLAttributes<HTMLElement>
  headClassName?: string
  place?: (item: WorkItem) => RowPlace
  /** In place of the rows when it has none. */
  empty?: ReactNode
  /**
   * A hierarchy: how deep each row is, the parents the list lacks heading the rows under them (`end`: those last, all
   * under them folded), and each row's chevron.
   */
  tree?: { depth: (item: WorkItem) => number; above: (item: WorkItem) => ReactNode; end?: ReactNode; fold: (item: WorkItem) => RowFold }
}

/**
 * Rows under their headings. ↑ ↓ (j k) move, Enter opens, Shift+F10 or the menu key opens the row's menu. In a
 * hierarchy, → expands the row, ← collapses it, or goes up to its parent.
 */
export function ItemList({ name, sections, state, end = 'date', narrow }: { name: string; sections: Section[]; state?: boolean; end?: RowEnd; narrow: boolean }) {
  const { focus, setFocus } = useApp()
  const embedded = useEmbedded()
  const ids = sections.flatMap((s) => s.items.map((i) => i.id))
  const open = useOpenItem(name, ids)

  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutKey(e)) return
      const at = focus !== undefined ? ids.indexOf(focus) : -1
      if (e.key === 'ArrowDown' || e.key === 'j') setFocus(ids[Math.min(at + 1, ids.length - 1)])
      else if (e.key === 'ArrowUp' || e.key === 'k') setFocus(ids[Math.max(at - 1, 0)])
      else if (e.key === 'Enter' && at >= 0) open(ids[at])
      else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && at >= 0) openMenuOf(ids[at])
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && at >= 0) {
        const section = sections.find((s) => s.items.some((i) => i.id === ids[at]))
        const item = section?.items.find((i) => i.id === ids[at])
        const fold = item && section?.tree?.fold(item)
        if (!item || !section?.tree) return
        if (e.key === 'ArrowRight') fold?.folded && fold.onFold()
        else if (fold && !fold.folded) fold.onFold()
        else if (item.parent !== undefined && ids.includes(item.parent)) setFocus(item.parent)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useScrollToFocus(focus)

  return sections.map((s) => (
    <section key={s.id} className="flex flex-col" {...s.attrs}>
      {s.head && <h2 className={cn('sticky top-0 z-2 flex h-8 shrink-0 items-center gap-2 border-b bg-muted px-3 font-medium whitespace-nowrap text-muted-foreground', s.headClassName)}>{s.head}</h2>}
      {s.items.map((i) => (
        <Fragment key={i.id}>
          {s.tree?.above(i)}
          <ItemRow item={i} state={s.state ?? state} end={end} narrow={narrow} onOpen={() => open(i.id)} place={s.place?.(i)} depth={s.tree?.depth(i)} fold={s.tree?.fold(i)} />
        </Fragment>
      ))}
      {s.tree?.end}
      {!s.items.length && s.empty}
      {s.foot && <div className="flex items-center gap-3 p-3 text-muted-foreground">{s.foot}</div>}
    </section>
  ))
}

/** The highlighted row's menu, as a right-click on it would open it. */
function openMenuOf(id: number) {
  const row = document.querySelector(`[data-item="${id}"]`)
  const box = row?.getBoundingClientRect()
  if (box) row!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + Math.min(160, box.width / 2), clientY: box.bottom }))
}

/** Back from a work item, or with the arrows, its row or card is in view. */
export function useScrollToFocus(focus: number | undefined) {
  useEffect(() => {
    if (focus !== undefined) document.querySelector(`[data-item="${focus}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focus])
}

export const HeadFact = ({ children }: { children: ReactNode }) => <span className="truncate font-normal tabular-nums">{children}</span>

/**
 * A view's work items in groups (by state, type or person), or (`none`) in one list; with `hierarchy`, each group's rows
 * under their parents, the ancestors it lacks as headings. Each group, and each row of a tree with rows under it, folds
 * (kept per view and grouping).
 */
export function GroupedList({ view, name, items, group, hierarchy, foot, narrow }: { view: string; name: string; items: WorkItem[]; group: Exclude<Grouping, 'parent'>; hierarchy: boolean; foot?: ReactNode; narrow: boolean }) {
  const parentOf = useParents(hierarchy ? items : [])
  const open = useOpenItem(name, [])
  // Only what is folded is kept: unfolded is the default.
  const [folds, setFolds] = useStored<Record<string, boolean>>('folds', {})
  const foldOf = (id: string): NonNullable<RowFold> => {
    const key = `${view}:list:${group}:${id}`
    const folded = !!folds[key]
    return {
      folded,
      onFold: () => {
        const next = { ...folds }
        if (folded) delete next[key]
        else next[key] = true
        setFolds(next)
      }
    }
  }

  const label = (g: ItemGroup, count: number) => (
    <>
      <GroupLabel group={g} parentOf={parentOf} onOpen={open} />
      <HeadFact>{count}</HeadFact>
    </>
  )
  const asTree = (rows: TreeRow[], section: string): Pick<Section, 'items' | 'tree'> => {
    const depths = new Map<number, number>()
    const heads = new Map<number, TreeRow[]>()
    const folding = new Map<number, RowFold>()
    let waiting: TreeRow[] = []
    // Below a folded row, until one as high as it.
    let foldedAt = Infinity
    for (const [n, row] of rows.entries()) {
      if (row.depth > foldedAt) continue
      foldedAt = Infinity
      const fold = (rows[n + 1]?.depth ?? -1) > row.depth ? foldOf(`${section}:${row.id}`) : null
      if (fold?.folded) foldedAt = row.depth
      folding.set(row.id, fold)
      if (!row.item) {
        waiting.push(row)
        continue
      }
      depths.set(row.id, row.depth)
      if (waiting.length) heads.set(row.id, waiting)
      waiting = []
    }
    const ghost = (row: TreeRow) => {
      const fold = folding.get(row.id)
      return (
        <div key={row.id} className="flex h-8 shrink-0 items-center gap-2 border-b border-border/60 bg-muted/40 pr-3 font-medium whitespace-nowrap text-muted-foreground" style={{ paddingInlineStart: indent(row.depth) }}>
          {fold ? <FoldButton folded={fold.folded} onFold={fold.onFold} name={parentOf(row.id)?.title ?? `work item ${row.id}`} /> : <FoldSpace />}
          {label({ key: String(row.id), items: [], parent: row.id }, row.count)}
        </div>
      )
    }
    const shown = new Set(depths.keys())
    return {
      items: rows.flatMap((r) => (r.item && shown.has(r.id) ? r.item : [])),
      tree: {
        depth: (item) => depths.get(item.id) ?? 0,
        above: (item) => heads.get(item.id)?.map(ghost),
        end: waiting.length > 0 && waiting.map(ghost),
        fold: (item) => folding.get(item.id) ?? null
      }
    }
  }
  /** A group: its heading folds it. */
  const grouped = (id: string, head: ReactNode, content: () => Pick<Section, 'items' | 'tree'>): Section => {
    const fold = foldOf(id)
    return {
      id,
      head: (
        <>
          <FoldButton folded={fold.folded} onFold={fold.onFold} name="group" />
          {head}
        </>
      ),
      ...(fold.folded ? { items: [] } : content())
    }
  }

  const sections: Section[] =
    group === 'none'
      ? [{ id: 'all', ...(hierarchy ? asTree(treeLines(items, parentOf), 'all') : { items }) }]
      : groupItems(items, group).map((g) => grouped(g.key, label(g, g.items.length), () => (hierarchy ? asTree(treeLines(g.items, parentOf), g.key) : { items: g.items })))
  const last = sections.at(-1)
  if (last) last.foot = foot
  return <ItemList name={name} sections={sections} state={group !== 'state'} narrow={narrow} />
}

/** A work item's ancestors, the topmost first, each opening it: what a parent's group or lane is part of. */
export function Ancestors({ id, parentOf, onOpen }: { id: number; parentOf: (id: number) => WorkItem | undefined; onOpen: (id: number) => void }) {
  return ancestorsOf(id, parentOf).map((a) => (
    <Fragment key={a.id}>
      <button type="button" title={`Open ${a.type.name} ${a.id}`} className="max-w-40 truncate rounded-sm font-normal outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(a.id)}>
        {a.title}
      </button>
      <ChevronRightIcon aria-hidden className="size-3 shrink-0" />
    </Fragment>
  ))
}

/** What a group's heading says: its state, its parent (whose title opens it), its type, or its person. */
export function GroupLabel({ group, parentOf, onOpen }: { group: ItemGroup; parentOf: (id: number) => WorkItem | undefined; onOpen: (id: number) => void }) {
  const show = usePersonName()
  if (group.state)
    return (
      <>
        <StateMark state={group.state} />
        <span className="truncate">{group.state.name}</span>
      </>
    )
  if (group.type)
    return (
      <>
        <TypeMark type={group.type} />
        <span className="truncate">{group.type.name}</span>
      </>
    )
  if (group.parent === undefined)
    return (
      <>
        <PersonMark person={group.person} className="size-4" />
        <span className="truncate" title={group.person?.name}>
          {group.person ? show(group.person) : 'No one'}
        </span>
      </>
    )
  if (group.parent === 'none') return <span className="truncate">No parent</span>
  const id = group.parent
  const parent = parentOf(id)
  return (
    <>
      {parent && <TypeMark type={parent.type} />}
      <span className="font-mono font-normal tabular-nums">{id}</span>
      <button
        type="button"
        className="min-w-0 truncate rounded-sm text-left text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        title={parent ? `Open ${parent.type.name} ${id}` : undefined}
        onClick={(e) => {
          e.stopPropagation()
          onOpen(id)
        }}
      >
        {parent?.title ?? `Work item ${id}`}
      </button>
      {parent && <StateMark state={parent.state} className="ml-0.5" />}
    </>
  )
}

/** Parents read so far, by id: their titles head their children's groups. */
const parentsRead = new Map<number, WorkItem>()
/** Parents asked and not given. */
const unreadable = new Set<number>()

/**
 * The parents of these work items and theirs, up to the top of the hierarchy: those on screen already, the others read
 * from Azure DevOps, a level at a time, once each.
 */
export function useParents(items: WorkItem[]): (id: number) => WorkItem | undefined {
  const { patched } = useApp()
  const [, update] = useState(0)
  const shown = new Map(items.map((i) => [i.id, i]))
  const missing = new Set<number>()
  for (const item of items) {
    const path = new Set<number>()
    for (let id = item.parent; id !== undefined && !path.has(id); ) {
      path.add(id)
      const known = shown.get(id) ?? parentsRead.get(id)
      if (!known) {
        // One Azure DevOps did not give (deleted, or not the user's to see) stays the top.
        if (!unreadable.has(id)) missing.add(id)
        break
      }
      id = known.parent
    }
  }
  const key = [...missing].sort((a, b) => a - b).join()
  useEffect(() => {
    if (!key) return
    let live = true
    // Without them a group says the parent's id.
    ado.byIds(key.split(',').map(Number)).then(
      (found) => {
        for (const p of found) parentsRead.set(p.id, p)
        for (const id of key.split(',').map(Number)) if (!parentsRead.has(id)) unreadable.add(id)
        if (live) update((n) => n + 1)
      },
      () => {}
    )
    return () => {
      live = false
    }
  }, [key])
  return (id) => {
    const found = shown.get(id) ?? parentsRead.get(id)
    return found && patched(found)
  }
}

/** All work items: what was opened lately, then everything; or what a search finds. */
export function AllItems({ name, query, page, total, foot, narrow }: { name: string; query: Query; page: Page; total?: number; foot?: ReactNode; narrow: boolean }) {
  const { patched } = useApp()
  const plain = !narrowed(query) && !query.filters.project?.length
  const lately = useLately(plain).map(patched)
  const sections: Section[] = plain
    ? [
        ...(lately.length ? [{ id: 'lately', head: 'Opened lately', items: lately }] : []),
        {
          id: 'all',
          head: (
            <>
              Everything, latest change first
              {total !== undefined && <HeadFact>{total >= 1000 ? 'over 1,000' : total.toLocaleString('en')}</HeadFact>}
            </>
          ),
          items: page.items.filter((i) => !lately.some((l) => l.id === i.id)),
          foot
        }
      ]
    : [
        {
          id: 'found',
          head: (
            <>
              {page.items.length}
              {page.next && '+'} found
              {query.text.trim() && <HeadFact>in titles and descriptions</HeadFact>}
            </>
          ),
          items: page.items,
          foot
        }
      ]
  return <ItemList name={name} sections={sections} state narrow={narrow} />
}

/** The work items opened last, four of them. */
function useLately(wanted: boolean): WorkItem[] {
  const [recent] = useStored<number[]>('recent', [])
  const [items, setItems] = useState<WorkItem[]>([])
  const ids = wanted ? recent.slice(0, 4).join() : ''
  useEffect(() => {
    let live = true
    if (ids)
      // Without them the list is whole.
      ado.byIds(ids.split(',').map(Number)).then(
        (found) => live && setItems(found),
        () => {}
      )
    return () => {
      live = false
    }
  }, [ids])
  return ids ? items : []
}

/** "Load 50 more". */
export function LoadMore({ load }: { load: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const more = async () => {
    setBusy(true)
    await load().catch((e: unknown) => toast.error(asAdoError(e).message))
    setBusy(false)
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} className="text-sm" onClick={() => void more()}>
      {busy && <Spinner data-icon="inline-start" />}
      Load more
    </Button>
  )
}
