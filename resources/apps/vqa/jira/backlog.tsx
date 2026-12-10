import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { Badge, cn, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { jira } from './data'
import { LoadMore, TicketList, type Section } from './list'
import { narrowed, sprintDates, sprintLeft } from './listing'
import { asJiraError, attempt } from './parts'
import { undoable, useApp } from './shared'
import type { BacklogGroup, Planning, Query, Rank, Ticket } from './types'

const plural = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`

/** Where a dragged ticket would land: next to a row, or at the bottom of a section (dropped on its head). */
interface Over {
  group: string
  key?: string
  side?: 'before' | 'after'
}
const sameOver = (a: Over | null, b: Over | null) => a?.group === b?.group && a?.key === b?.key && a?.side === b?.side

/**
 * The team's order, as in Jira: running sprints, coming sprints, then the rest, a space after the other. Rows are
 * dragged to rank them and to move them between sprints; ⌥↑ ⌥↓ move the highlighted one.
 */
export function Backlog({ name, query, groups, onChange, narrow }: { name: string; query: Query; groups: BacklogGroup[]; onChange: (groups: BacklogGroup[]) => void; narrow: boolean }) {
  const { patch, focus } = useApp()
  const embedded = useEmbedded()
  const [folds, setFolds] = useStored<Record<string, boolean>>('backlog-folds', {})
  const plannings = usePlannings(groups.map((g) => g.space))
  const [lifted, setLifted] = useState<Ticket | null>(null)
  const [over, setOver] = useState<Over | null>(null)
  // Undo and Jira's answers come later: they act on what shows then.
  const latest = useRef(groups)
  useLayoutEffect(() => {
    latest.current = groups
  })

  const many = new Set(groups.map((g) => g.space)).size > 1
  const filtered = narrowed(query)
  const may = (space: string) => plannings[space]?.canPlan === true
  const ranks = (space: string) => plannings[space]?.ranked !== false

  /** Puts a ticket in a section at a rank: here at once, then in Jira; Undo puts it back. */
  function move(ticket: Ticket, to: BacklogGroup, at: Rank) {
    const all = latest.current
    const from = groupOf(all, ticket)
    if (!from) return
    const was = from.tickets.findIndex((t) => t.id === ticket.id)
    const index = spot(to, ticket, at)
    if (index === -1 || (from.id === to.id && index === was)) return
    const others = to.tickets.filter((t) => t.id !== ticket.id)
    const rank: Rank | undefined = index === null ? 'bottom' : others[index] ? { before: others[index].key } : others[index - 1] ? { after: others[index - 1].key } : undefined
    const left = from.tickets.filter((t) => t.id !== ticket.id)
    const back: Rank | undefined = left[was] ? { before: left[was].key } : left[was - 1] ? { after: left[was - 1].key } : undefined
    const sprintIds = [...ticket.sprintIds.filter((id) => !all.some((g) => g.sprint?.id === id)), ...(to.sprint ? [to.sprint.id] : [])]

    const putBack = () => {
      patch(ticket.id, { sprintIds: ticket.sprintIds })
      onChange(placed(latest.current, ticket, from.id, spot(from, ticket, back ?? 'top')))
    }

    // In its own section Jira is asked for a rank, into another for a move (which ranks it too).
    const same = from.id === to.id
    const ask = (into: BacklogGroup, where?: Rank) =>
      same && where ? jira.rank(ticket.key, ticket.space, into.sprint?.id ?? null, where) : jira.toSprint(ticket.key, ticket.space, into.sprint?.id ?? null, where)
    onChange(placed(all, { ...ticket, sprintIds }, to.id, index))
    patch(ticket.id, { sprintIds })
    ask(to, rank).then(
      () =>
        undoable(same ? `${ticket.key} moved` : `${ticket.key} moved to ${to.sprint?.name ?? 'the backlog'}`, async () => {
          putBack()
          await ask(from, back)
        }),
      (error: unknown) => {
        putBack()
        const e = asJiraError(error)
        const plain = e.kind === 'refused' ? `Jira refused to move ${ticket.key}${same ? '' : ` to ${to.sprint?.name ?? 'the backlog'}`}.` : e.message
        toast.error(plain, { description: e.said.join(' ') || undefined })
      }
    )
  }

  // ⌥↑ ⌥↓: the highlighted row one place up or down in its section.
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !focus) return
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"], [role="menu"]')) return
      const group = latest.current.find((g) => !folds[g.id] && g.tickets.some((t) => t.key === focus))
      if (!group || !may(group.space) || !ranks(group.space)) return
      const at = group.tickets.findIndex((t) => t.key === focus)
      const other = group.tickets[at + (e.key === 'ArrowUp' ? -1 : 1)]
      e.preventDefault()
      if (other) move(group.tickets[at], group, e.key === 'ArrowUp' ? { before: other.key } : { after: other.key })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const lift = (ticket: Ticket) => {
    if (!may(ticket.space)) return
    // After the browser took its picture of the row.
    setTimeout(() => setLifted(ticket))
  }
  const drop = () => {
    setLifted(null)
    setOver(null)
  }

  const dropOn = (group: BacklogGroup) => ({
    onDragOver: (e: DragEvent) => {
      if (!lifted || lifted.space !== group.space || !may(group.space)) return
      const row = (e.target as Element).closest<HTMLElement>('[data-ticket]')
      const key = row?.dataset.ticket
      const own = groupOf(latest.current, lifted)?.id === group.id
      let next: Over | null = null
      // Without rank only the heads take a drop: a ticket can change sprint, not order.
      if (!row) next = own && !ranks(group.space) ? null : { group: group.id }
      else if (key !== lifted.key && ranks(group.space)) {
        const box = row.getBoundingClientRect()
        next = { group: group.id, key, side: e.clientY < box.top + box.height / 2 ? 'before' : 'after' }
      }
      setOver((o) => (sameOver(o, next) ? o : next))
      if (!next) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver((o) => (o?.group === group.id ? null : o)),
    onDrop: (e: DragEvent) => {
      if (!lifted || over?.group !== group.id) return
      e.preventDefault()
      const at: Rank = over.key ? (over.side === 'before' ? { before: over.key } : { after: over.key }) : 'bottom'
      drop()
      move(lifted, group, at)
    },
    className: cn(lifted && lifted.space !== group.space && 'opacity-40')
  })

  const facts = (group: BacklogGroup) => {
    const { sprint, tickets, total = tickets.length } = group
    if (sprint) return (narrow ? [sprintLeft(sprint)] : [sprintDates(sprint), sprintLeft(sprint)]).filter(Boolean).join(' · ')
    if (filtered) return `${total.toLocaleString('en')} match`
    return total > tickets.length ? `about ${total.toLocaleString('en')}` : plural(total, 'ticket')
  }
  const counts = ({ tickets, total = tickets.length }: BacklogGroup) => {
    const points = tickets.reduce((sum, t) => sum + (t.points ?? 0), 0)
    return `${plural(total, 'ticket')} · ${plural(points, 'point')}`
  }

  const sections: Section[] = groups
    .filter((g) => !filtered || g.tickets.length)
    .map((group) => {
      const folded = !!folds[group.id]
      const active = group.sprint?.state === 'active'
      const ranked = (ticket: Ticket) => ({
        toSprint: (sprint: { id: number } | null) => {
          const to = groups.find((g) => g.space === ticket.space && (sprint ? g.sprint?.id === sprint.id : !g.sprint))
          if (to) move(ticket, to, 'bottom')
        },
        top: () => move(ticket, group, 'top'),
        bottom: () => move(ticket, group, 'bottom')
      })
      return {
        id: group.id,
        attrs: dropOn(group),
        headClassName: cn('text-foreground', over?.group === group.id && 'ring-2 ring-info ring-inset'),
        head: (
          <>
            <button type="button" aria-expanded={!folded} className="flex min-w-0 shrink-0 items-center gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setFolds({ ...folds, [group.id]: !folded })}>
              {folded ? <ChevronRightIcon className="size-3.5 text-muted-foreground" /> : <ChevronDownIcon className="size-3.5 text-muted-foreground" />}
              {many && <span className="font-normal text-muted-foreground">{group.space}</span>}
              <span className="truncate">{group.sprint?.name ?? 'Backlog'}</span>
            </button>
            {active && <Badge variant="info">Active</Badge>}
            <span className="min-w-0 truncate font-normal text-muted-foreground tabular-nums">{facts(group)}</span>
            {group.sprint && <span className="ml-auto shrink-0 font-normal text-muted-foreground tabular-nums">{counts(group)}</span>}
          </>
        ),
        tickets: folded ? [] : group.tickets,
        status: active,
        place: (ticket: Ticket) => ({
          ranked: ranked(ticket),
          lifted: lifted?.id === ticket.id,
          line: over?.group === group.id && over.key === ticket.key ? over.side : undefined,
          onLift: () => lift(ticket),
          onDrop: drop
        }),
        empty: !folded && <div className="h-9" />,
        foot: !folded && group.next && (
          <LoadMore
            load={async () => {
              const more = await jira.backlogMore(group, query)
              onChange(latest.current.map((g) => (g.id === group.id ? { ...g, tickets: [...g.tickets, ...more.tickets], next: more.next } : g)))
            }}
          />
        )
      }
    })
  return <TicketList name={name} sections={sections} end="points" narrow={narrow} />
}

/** What the user may do in each space on screen, once Jira has said. */
function usePlannings(spaces: string[]): Record<string, Planning | undefined> {
  const [plannings, setPlannings] = useState<Record<string, Planning>>({})
  const key = [...new Set(spaces)].join()
  useEffect(() => {
    let live = true
    for (const space of key.split(',').filter(Boolean))
      void attempt(() => jira.planning(space)).then((p) => live && p.value && setPlannings((all) => ({ ...all, [space]: p.value })))
    return () => {
      live = false
    }
  }, [key])
  return plannings
}

const groupOf = (groups: BacklogGroup[], ticket: Ticket) => groups.find((g) => g.tickets.some((t) => t.id === ticket.id))

/** The index a rank gives among a section's other rows: null past what is loaded, -1 next to a row that is gone. */
function spot(group: BacklogGroup, ticket: Ticket, at: Rank): number | null {
  const others = group.tickets.filter((t) => t.id !== ticket.id)
  if (at === 'top') return 0
  if (at === 'bottom') return group.next ? null : others.length
  const n = others.findIndex((t) => t.key === ('before' in at ? at.before : at.after))
  return n === -1 ? -1 : 'before' in at ? n : n + 1
}

/** The sections with the ticket at `index` of section `to` (out of sight when null), and their counts. */
function placed(groups: BacklogGroup[], ticket: Ticket, to: string, index: number | null): BacklogGroup[] {
  return groups.map((g) => {
    const had = g.tickets.some((t) => t.id === ticket.id)
    const tickets = g.tickets.filter((t) => t.id !== ticket.id)
    if (g.id === to) {
      if (index !== null && index !== -1) tickets.splice(index, 0, ticket)
      return { ...g, tickets, total: g.total !== undefined && !had ? g.total + 1 : g.total }
    }
    return had ? { ...g, tickets, total: g.total !== undefined ? g.total - 1 : g.total } : g
  })
}
