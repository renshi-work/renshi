import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Button, cn, Spinner, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { jira } from './data'
import { listGroups, narrowed, shortcutKey } from './listing'
import { asJiraError, StatusMark } from './parts'
import { TicketRow, type RowEnd, type RowPlace } from './row'
import { useApp, useOpenTicket } from './shared'
import type { Column, Page, Query, Ticket } from './types'

/** A part of a list: a status, a sprint, what was opened lately. */
export interface Section {
  id: string
  head?: ReactNode
  tickets: Ticket[]
  foot?: ReactNode
  /** Its rows show their status, whatever the list says. */
  status?: boolean
  /** Its own handlers and looks: the backlog's drops. */
  attrs?: HTMLAttributes<HTMLElement>
  headClassName?: string
  place?: (ticket: Ticket) => RowPlace
  /** In place of the rows when it has none. */
  empty?: ReactNode
}

/** Rows under their headings. ↑ ↓ (j k) move, Enter opens, Shift+F10 or the menu key opens the row's menu. */
export function TicketList({ name, sections, status, end = 'date', narrow }: { name: string; sections: Section[]; status?: boolean; end?: RowEnd; narrow: boolean }) {
  const { focus, setFocus } = useApp()
  const embedded = useEmbedded()
  const keys = sections.flatMap((s) => s.tickets.map((t) => t.key))
  const open = useOpenTicket(name, keys)

  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutKey(e)) return
      const at = focus ? keys.indexOf(focus) : -1
      if (e.key === 'ArrowDown' || e.key === 'j') setFocus(keys[Math.min(at + 1, keys.length - 1)])
      else if (e.key === 'ArrowUp' || e.key === 'k') setFocus(keys[Math.max(at - 1, 0)])
      else if (e.key === 'Enter' && at >= 0) open(keys[at])
      else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && at >= 0) openMenuOf(keys[at])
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
      {s.tickets.map((t) => (
        <TicketRow key={t.id} ticket={t} status={s.status ?? status} end={end} narrow={narrow} onOpen={() => open(t.key)} place={s.place?.(t)} />
      ))}
      {!s.tickets.length && s.empty}
      {s.foot && <div className="flex items-center gap-3 p-3 text-xs text-muted-foreground">{s.foot}</div>}
    </section>
  ))
}

/** The highlighted row's menu, as a right-click on it would open it. */
function openMenuOf(key: string) {
  const row = document.querySelector(`[data-ticket="${CSS.escape(key)}"]`)
  const box = row?.getBoundingClientRect()
  if (box) row!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + Math.min(160, box.width / 2), clientY: box.bottom }))
}

/** Back from a ticket, or with the arrows, its row or card is in view. */
export function useScrollToFocus(focus: string | undefined) {
  useEffect(() => {
    if (focus) document.querySelector(`[data-ticket="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focus])
}

export const HeadFact = ({ children }: { children: ReactNode }) => <span className="truncate font-normal tabular-nums">{children}</span>

/** A view grouped by status. `board`: its columns, for the order. */
export function StatusList({ name, tickets, board, foot, narrow }: { name: string; tickets: Ticket[]; board?: Column[]; foot?: ReactNode; narrow: boolean }) {
  const groups = listGroups(tickets, board?.flatMap((c) => c.statusIds))
  const sections = groups.map(({ status, tickets }, n) => ({
    id: status.name,
    head: (
      <>
        <StatusMark status={status} />
        {status.name}
        <HeadFact>{tickets.length}</HeadFact>
      </>
    ),
    tickets,
    foot: n === groups.length - 1 && foot
  }))
  return <TicketList name={name} sections={sections} narrow={narrow} />
}

/** All tickets: what was opened lately, then everything; or what a search finds. */
export function AllTickets({ name, query, page, total, foot, narrow }: { name: string; query: Query; page: Page; total?: number; foot?: ReactNode; narrow: boolean }) {
  const { patched } = useApp()
  const plain = !narrowed(query) && !query.filters.space?.length
  const lately = useLately(plain).map(patched)
  const sections: Section[] = plain
    ? [
        ...(lately.length ? [{ id: 'lately', head: 'Opened lately', tickets: lately }] : []),
        {
          id: 'all',
          head: (
            <>
              Everything, latest change first
              {total !== undefined && <HeadFact>about {total.toLocaleString('en')}</HeadFact>}
            </>
          ),
          tickets: page.tickets.filter((t) => !lately.some((l) => l.id === t.id)),
          foot
        }
      ]
    : [
        {
          id: 'found',
          head: (
            <>
              {page.tickets.length}
              {page.next && '+'} found
              {query.text.trim() && <HeadFact>in titles, descriptions and comments</HeadFact>}
            </>
          ),
          tickets: page.tickets,
          foot
        }
      ]
  return <TicketList name={name} sections={sections} status narrow={narrow} />
}

/** The tickets opened last, four of them. */
function useLately(wanted: boolean): Ticket[] {
  const [recent] = useStored<string[]>('recent', [])
  const [tickets, setTickets] = useState<Ticket[]>([])
  const keys = wanted ? recent.slice(0, 4).join() : ''
  useEffect(() => {
    let live = true
    if (keys)
      // Without them the list is whole.
      jira.byKeys(keys.split(',')).then(
        (found) => live && setTickets(keys.split(',').flatMap((k) => found.find((t) => t.key === k) ?? [])),
        () => {}
      )
    return () => {
      live = false
    }
  }, [keys])
  return keys ? tickets : []
}

/** "Load 50 more". */
export function LoadMore({ load }: { load: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const more = async () => {
    setBusy(true)
    await load().catch((e: unknown) => toast.error(asJiraError(e).message))
    setBusy(false)
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void more()}>
      {busy && <Spinner data-icon="inline-start" />}
      Load 50 more
    </Button>
  )
}
