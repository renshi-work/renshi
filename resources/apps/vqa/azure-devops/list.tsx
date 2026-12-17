import { Fragment, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { cn, Spinner, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ChevronRightIcon } from 'lucide-react'
import { ado } from './data'
import { ancestorsOf, groupItems, indent, narrowed, shortcutKey, treeLines, type ItemGroup, type TreeRow } from './listing'
import { asAdoError, PersonMark, StateMark, TypeMark, usePersonName } from './parts'
import { FoldButton, FoldSpace, ItemRow, type RowEnd, type RowFold, type RowPlace } from './row'
import { usePanel } from './panel'
import { useApp, useOpenItem } from './shared'
import type { Grouping, Page, Query, View, WorkItem } from './types'
import { Button } from './ui'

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
  /** A hierarchy: its rows in order, the parents the list lacks among them, in place of `items`' rows. */
  tree?: TreeLine[]
}

/** A row of a hierarchy: one of the list's work items, or a parent the list lacks (`item` once read), with its chevron. */
export interface TreeLine {
  id: number
  depth: number
  item?: WorkItem
  fold: RowFold
}

/**
 * Rows under their headings. ↑ ↓ (j k) move, Enter opens, Shift+F10 or the menu key opens the row's menu. In a
 * hierarchy, → expands the row, ← collapses it, or goes up to its parent.
 */
export function ItemList({ name, sections, state, end = 'date', hidden = [], narrow }: { name: string; sections: Section[]; state?: boolean; end?: RowEnd; hidden?: View['hidden']; narrow: boolean }) {
  const { focus, setFocus } = useApp()
  const embedded = useEmbedded()
  // A parent the list lacks is a row like the others: the arrows reach it, Enter opens it.
  const lines = (s: Section): (Partial<TreeLine> & { id: number })[] => s.tree ?? s.items.map((i) => ({ id: i.id, item: i }))
  const ids = sections.flatMap((s) => lines(s).map((l) => l.id))
  const open = useOpenItem(name, ids)
  // With a work item in the side panel, the panel follows the highlight.
  const panel = usePanel()
  const move = (to: number | undefined) => to !== undefined && (panel?.id !== undefined ? open(to, 'panel') : setFocus(to))

  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutKey(e)) return
      const at = focus !== undefined ? ids.indexOf(focus) : -1
      if (e.key === 'ArrowDown' || e.key === 'j') move(ids[Math.min(at + 1, ids.length - 1)])
      else if (e.key === 'ArrowUp' || e.key === 'k') move(ids[Math.max(at - 1, 0)])
      else if (e.key === 'Enter' && at >= 0) open(ids[at])
      else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && at >= 0) openMenuOf(ids[at])
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && at >= 0) {
        const line = sections.flatMap((s) => s.tree ?? []).find((l) => l.id === ids[at])
        if (!line) return
        const { fold, item } = line
        if (e.key === 'ArrowRight') fold?.folded && fold.onFold()
        else if (fold && !fold.folded) fold.onFold()
        else if (item?.parent !== undefined && ids.includes(item.parent)) move(item.parent)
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
      {lines(s).map((l) =>
        l.item ? (
          <ItemRow key={l.id} item={l.item} state={s.state ?? state} end={end} hidden={hidden} narrow={narrow} onOpen={(how) => open(l.id, how)} place={s.place?.(l.item)} depth={l.depth} fold={l.fold} />
        ) : (
          <UnreadRow key={l.id} id={l.id} depth={l.depth ?? 0} fold={l.fold ?? null} />
        )
      )}
      {!s.items.length && s.empty}
      {s.foot && <div className="flex items-center gap-3 p-3 text-muted-foreground">{s.foot}</div>}
    </section>
  ))
}

/** A parent the list lacks, not read (yet, or not the user's to see): its id, in the rows' columns. */
function UnreadRow({ id, depth, fold }: { id: number; depth: number; fold: RowFold }) {
  const focused = useApp().focus === id
  return (
    <div data-item={id} aria-current={focused || undefined} className={cn('flex min-h-9 shrink-0 items-center gap-2 border-b border-border/60 py-1 pr-3 text-muted-foreground', indent(depth), focused && 'bg-muted/50')}>
      {fold ? <FoldButton folded={fold.folded} onFold={fold.onFold} name={`work item ${id}`} /> : <FoldSpace />}
      <span className="size-4 shrink-0" />
      <span className="w-14 shrink-0 truncate font-mono tabular-nums">{id}</span>
      <span className="truncate">Work item {id}</span>
    </div>
  )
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
export function GroupedList({ view, name, items, group, hierarchy, foot, hidden, narrow }: { view: string; name: string; items: WorkItem[]; group: Exclude<Grouping, 'parent'>; hierarchy: boolean; foot?: ReactNode; hidden: View['hidden']; narrow: boolean }) {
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
    const tree: TreeLine[] = []
    // Below a folded row, until one as high as it.
    let foldedAt = Infinity
    for (const [n, row] of rows.entries()) {
      if (row.depth > foldedAt) continue
      foldedAt = Infinity
      const fold = (rows[n + 1]?.depth ?? -1) > row.depth ? foldOf(`${section}:${row.id}`) : null
      if (fold?.folded) foldedAt = row.depth
      tree.push({ id: row.id, depth: row.depth, item: row.item ?? parentOf(row.id), fold })
    }
    const shown = new Set(tree.map((l) => l.id))
    return { items: rows.flatMap((r) => (r.item && shown.has(r.id) ? r.item : [])), tree }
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
  return <ItemList name={name} sections={sections} state={group !== 'state'} hidden={hidden} narrow={narrow} />
}

/** A work item's ancestors, the topmost first, each opening it: what a parent's lane is part of. Titles whole, wrapping. */
export function Ancestors({ id, parentOf, onOpen }: { id: number; parentOf: (id: number) => WorkItem | undefined; onOpen: (id: number) => void }) {
  return ancestorsOf(id, parentOf).map((a) => (
    <Fragment key={a.id}>
      <button type="button" title={`Open ${a.type.name} ${a.id}`} className="rounded-sm text-left font-normal outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(a.id)}>
        {a.title}
      </button>
      <ChevronRightIcon aria-hidden className="size-3 shrink-0" />
    </Fragment>
  ))
}

/**
 * What a group's heading says: its state, its parent (whose title opens it), its type, or its person. `whole`: the
 * parent's title wraps instead of being cut (a board's lane).
 */
export function GroupLabel({ group, parentOf, onOpen, whole }: { group: ItemGroup; parentOf: (id: number) => WorkItem | undefined; onOpen: (id: number) => void; whole?: boolean }) {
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
        className={cn('min-w-0 rounded-sm text-left text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring', !whole && 'truncate')}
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
export function AllItems({ name, query, page, total, foot, hidden, narrow }: { name: string; query: Query; page: Page; total?: number; foot?: ReactNode; hidden: View['hidden']; narrow: boolean }) {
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
  return <ItemList name={name} sections={sections} state hidden={hidden} narrow={narrow} />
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
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void more()}>
      {busy && <Spinner data-icon="inline-start" />}
      Load more
    </Button>
  )
}
