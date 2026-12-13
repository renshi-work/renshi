import { Fragment, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Button, cn, Spinner, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ado } from './data'
import { groupItems, indent, itemTree, narrowed, shortcutKey, type ItemGroup, type TreeRow } from './listing'
import { asAdoError, PersonMark, StateMark, TypeMark, usePersonName } from './parts'
import { ItemRow, type RowEnd, type RowPlace } from './row'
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
  /** A hierarchy: how deep each row is, and the parents the list lacks, heading the rows under them. */
  tree?: { depth: (item: WorkItem) => number; above: (item: WorkItem) => ReactNode }
}

/** Rows under their headings. ↑ ↓ (j k) move, Enter opens, Shift+F10 or the menu key opens the row's menu. */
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
      else return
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
          <ItemRow item={i} state={s.state ?? state} end={end} narrow={narrow} onOpen={() => open(i.id)} place={s.place?.(i)} depth={s.tree?.depth(i)} />
        </Fragment>
      ))}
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

/** A view's work items in groups (by state, parent, type or person), or (`none`) in one list. */
export function GroupedList({ name, items, group, foot, narrow }: { name: string; items: WorkItem[]; group: Grouping; foot?: ReactNode; narrow: boolean }) {
  const parentOf = useParents(group === 'parent' ? items : [])
  const open = useOpenItem(name, [])
  if (group === 'none') return <ItemList name={name} sections={[{ id: 'all', items, foot }]} state narrow={narrow} />
  if (group === 'parent') {
    const trees = itemTree(items, parentOf)
    const sections = trees.map((t, n): Section => {
      const depths = new Map<number, number>()
      const heads = new Map<number, TreeRow[]>()
      let waiting: TreeRow[] = []
      for (const row of t.rows) {
        if (!row.item) {
          waiting.push(row)
          continue
        }
        depths.set(row.id, row.depth)
        if (waiting.length) heads.set(row.id, waiting)
        waiting = []
      }
      return {
        id: String(t.root),
        head: (
          <>
            <GroupLabel group={{ key: String(t.root), items: [], parent: t.root }} parentOf={parentOf} onOpen={open} />
            <HeadFact>{t.count}</HeadFact>
          </>
        ),
        items: t.rows.flatMap((r) => r.item ?? []),
        foot: n === trees.length - 1 && foot,
        tree: {
          depth: (item) => depths.get(item.id) ?? 0,
          above: (item) =>
            heads.get(item.id)?.map((row) => (
              <div key={row.id} className="flex h-8 shrink-0 items-center gap-2 border-b border-border/60 bg-muted/40 pr-3 text-xs font-medium whitespace-nowrap text-muted-foreground" style={{ paddingInlineStart: indent(row.depth) }}>
                <GroupLabel group={{ key: String(row.id), items: [], parent: row.id }} parentOf={parentOf} onOpen={open} />
                <HeadFact>{row.count}</HeadFact>
              </div>
            ))
        }
      }
    })
    return <ItemList name={name} sections={sections} state narrow={narrow} />
  }
  const groups = groupItems(items, group)
  const sections = groups.map((g, n) => ({
    id: g.key,
    head: (
      <>
        <GroupLabel group={g} parentOf={parentOf} onOpen={open} />
        <HeadFact>{g.items.length}</HeadFact>
      </>
    ),
    items: g.items,
    foot: n === groups.length - 1 && foot
  }))
  return <ItemList name={name} sections={sections} state={group !== 'state'} narrow={narrow} />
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
