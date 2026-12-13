import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Button, cn, Spinner, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ado } from './data'
import { listGroups, narrowed, shortcutKey } from './listing'
import { asAdoError, StateMark } from './parts'
import { ItemRow, type RowEnd, type RowPlace } from './row'
import { useApp, useOpenItem } from './shared'
import type { Page, Query, WorkItem } from './types'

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
      {s.head && <h2 className={cn('sticky top-0 z-2 flex h-8 shrink-0 items-center gap-2 border-b bg-muted px-3 text-xs font-medium whitespace-nowrap text-muted-foreground', s.headClassName)}>{s.head}</h2>}
      {s.items.map((i) => (
        <ItemRow key={i.id} item={i} state={s.state ?? state} end={end} narrow={narrow} onOpen={() => open(i.id)} place={s.place?.(i)} />
      ))}
      {!s.items.length && s.empty}
      {s.foot && <div className="flex items-center gap-3 p-3 text-xs text-muted-foreground">{s.foot}</div>}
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

/** A view grouped by state. */
export function StateList({ name, items, foot, narrow }: { name: string; items: WorkItem[]; foot?: ReactNode; narrow: boolean }) {
  const groups = listGroups(items)
  const sections = groups.map(({ state, items }, n) => ({
    id: state.name,
    head: (
      <>
        <StateMark state={state} />
        {state.name}
        <HeadFact>{items.length}</HeadFact>
      </>
    ),
    items,
    foot: n === groups.length - 1 && foot
  }))
  return <ItemList name={name} sections={sections} narrow={narrow} />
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
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void more()}>
      {busy && <Spinner data-icon="inline-start" />}
      Load more
    </Button>
  )
}
