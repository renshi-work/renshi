import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { Badge, cn, toast } from '@renshi/ui'
import { useEmbedded, useStored } from '@renshi/app'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { ado } from './data'
import { ItemList, LoadMore, type Section } from './list'
import { narrowed, sprintDates, sprintLeft } from './listing'
import { attempt, sayRefused } from './parts'
import { useApp } from './shared'
import { remember } from './undo'
import type { BacklogGroup, Column, Planning, Query, Rank, Scope, WorkItem } from './types'

const plural = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`
const teamOf = (g: { project: string; team: string }) => `${g.project}:${g.team}`

/** Where a dragged work item would land: next to a row, or at the bottom of a section (dropped on its head). */
interface Over {
  group: string
  id?: number
  side?: 'before' | 'after'
}
const sameOver = (a: Over | null, b: Over | null) => a?.group === b?.group && a?.id === b?.id && a?.side === b?.side

/**
 * The team's order, as in Azure DevOps: the current sprint, the coming ones, then the rest, a team after the other. Rows
 * are dragged to rank them and to move them between sprints; ⌥↑ ⌥↓ move the highlighted one.
 */
export function Backlog({ name, query, groups, onChange, hidden, narrow }: { name: string; query: Query; groups: BacklogGroup[]; onChange: (groups: BacklogGroup[]) => void; hidden: Column[]; narrow: boolean }) {
  const { patch, focus } = useApp()
  const embedded = useEmbedded()
  const [folds, setFolds] = useStored<Record<string, boolean>>('backlog-folds', {})
  const plannings = usePlannings(groups)
  const [lifted, setLifted] = useState<{ item: WorkItem; team: string } | null>(null)
  const [over, setOver] = useState<Over | null>(null)
  // Azure DevOps' answer and Undo come later: they act on what shows then.
  const latest = useRef(groups)
  useLayoutEffect(() => {
    latest.current = groups
  })

  const many = new Set(groups.map(teamOf)).size > 1
  const filtered = narrowed(query)

  /** Its neighbours in a section once placed at `index` (null: after everything, loaded or not). */
  const between = (group: BacklogGroup, item: WorkItem, index: number | null) => {
    const others = group.items.filter((i) => i.id !== item.id)
    if (index === null) return { previous: group.next ? Number(group.next.split(',').pop()) : others.at(-1)?.id }
    return { previous: others[index - 1]?.id, next: others[index]?.id }
  }

  /** Puts a work item in a section at a rank: here at once, then in Azure DevOps; a refusal or Undo puts it back. */
  function move(item: WorkItem, to: BacklogGroup, at: Rank) {
    const all = latest.current
    const from = groupOf(all, item)
    const plan = plannings[teamOf(to)]
    if (!from || !plan || teamOf(from) !== teamOf(to)) return
    const scope: Scope = { project: to.project, team: to.team }
    const was = from.items.findIndex((i) => i.id === item.id)
    const index = spot(to, item, at)
    if (index === -1 || (from.id === to.id && index === was)) return
    const same = from.id === to.id
    const path = to.sprint?.path ?? plan.backlog
    const back = between(from, item, was)

    const putBack = () => {
      patch(item.id, { iteration: item.iteration })
      onChange(placed(latest.current, item, from.id, was))
    }
    // In its own section Azure DevOps is asked for a rank; into another, first for the sprint.
    const ask = async (into: BacklogGroup, near: { previous?: number; next?: number }) => {
      if (!same) await ado.toSprint(item, plan, into.sprint ?? null)
      await ado.rank(item, scope, near)
    }
    onChange(placed(all, { ...item, iteration: path }, to.id, index))
    patch(item.id, { iteration: path })
    ask(to, between(to, item, index)).then(
      () =>
        remember({
          item: item.id,
          label: same ? 'move' : `move to ${to.sprint?.name ?? 'the backlog'}`,
          undo: async () => {
            putBack()
            await ask(from, back)
          }
        }),
      (error: unknown) => {
        putBack()
        const said = sayRefused(error)
        toast.error(same ? `Azure DevOps refused to move #${item.id}.` : `Azure DevOps refused to move #${item.id} to ${to.sprint?.name ?? 'the backlog'}.`, { description: said.description })
      }
    )
  }

  // ⌥↑ ⌥↓: the highlighted row one place up or down in its section.
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || focus === undefined) return
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"], [role="menu"]')) return
      const group = latest.current.find((g) => !folds[g.id] && g.items.some((i) => i.id === focus))
      if (!group) return
      const at = group.items.findIndex((i) => i.id === focus)
      const other = group.items[at + (e.key === 'ArrowUp' ? -1 : 1)]
      e.preventDefault()
      if (other) move(group.items[at], group, e.key === 'ArrowUp' ? { before: other.id } : { after: other.id })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const lift = (item: WorkItem, group: BacklogGroup) => {
    // After the browser took its picture of the row.
    setTimeout(() => setLifted({ item, team: teamOf(group) }))
  }
  const drop = () => {
    setLifted(null)
    setOver(null)
  }

  const dropOn = (group: BacklogGroup) => ({
    onDragOver: (e: DragEvent) => {
      if (!lifted || lifted.team !== teamOf(group)) return
      const row = (e.target as Element).closest<HTMLElement>('[data-item]')
      const id = row ? Number(row.dataset.item) : undefined
      let next: Over | null = null
      if (!row) next = { group: group.id }
      else if (id !== lifted.item.id) {
        const box = row.getBoundingClientRect()
        next = { group: group.id, id, side: e.clientY < box.top + box.height / 2 ? 'before' : 'after' }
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
      const at: Rank = over.id !== undefined ? (over.side === 'before' ? { before: over.id } : { after: over.id }) : 'bottom'
      drop()
      move(lifted.item, group, at)
    },
    className: cn(lifted && lifted.team !== teamOf(group) && 'opacity-40')
  })

  const facts = (group: BacklogGroup) => {
    const { sprint, total } = group
    if (sprint) return (narrow ? [sprintLeft(sprint)] : [sprintDates(sprint), sprintLeft(sprint)]).filter(Boolean).join(' · ')
    if (filtered) return `${total.toLocaleString('en')} match`
    return plural(total, 'item')
  }
  const counts = ({ items, total }: BacklogGroup) => {
    const effort = items.reduce((sum, i) => sum + (i.effort ?? 0), 0)
    return `${plural(total, 'item')} · ${effort.toLocaleString('en')} effort`
  }

  const sections: Section[] = groups
    .filter((g) => !filtered || g.items.length)
    .map((group) => {
      const folded = !!folds[group.id]
      const current = group.sprint?.timeFrame === 'current'
      const ranked = (item: WorkItem) => ({
        toSprint: (sprint: { path: string } | null) => {
          const to = groups.find((g) => teamOf(g) === teamOf(group) && (sprint ? g.sprint?.path === sprint.path : !g.sprint))
          if (to) move(item, to, 'bottom')
        },
        top: () => move(item, group, 'top'),
        bottom: () => move(item, group, 'bottom')
      })
      return {
        id: group.id,
        attrs: dropOn(group),
        headClassName: cn('text-foreground', over?.group === group.id && over.id === undefined && 'ring-2 ring-info ring-inset'),
        head: (
          <>
            <button
              type="button"
              aria-expanded={!folded}
              className="flex min-w-0 shrink-0 items-center gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setFolds({ ...folds, [group.id]: !folded })}
            >
              {folded ? <ChevronRightIcon className="size-3.5 text-muted-foreground" /> : <ChevronDownIcon className="size-3.5 text-muted-foreground" />}
              {many && <span className="font-normal text-muted-foreground">{group.team}</span>}
              <span className="truncate">{group.sprint?.name ?? 'Backlog'}</span>
            </button>
            {current && <Badge variant="info" className="text-sm">Current</Badge>}
            <span className="min-w-0 truncate font-normal text-muted-foreground tabular-nums">{facts(group)}</span>
            {group.sprint && <span className="ml-auto shrink-0 font-normal text-muted-foreground tabular-nums">{counts(group)}</span>}
          </>
        ),
        items: folded ? [] : group.items,
        state: current,
        place: (item: WorkItem) => ({
          ranked: ranked(item),
          lifted: lifted?.item.id === item.id,
          line: over?.group === group.id && over.id === item.id ? over.side : undefined,
          onLift: () => lift(item, group),
          onDrop: drop
        }),
        empty: !folded && <div className="h-9" />,
        foot: !folded && group.next && (
          <LoadMore
            load={async () => {
              const more = await ado.backlogMore(group)
              onChange(latest.current.map((g) => (g.id === group.id ? { ...g, items: [...g.items, ...more.items], next: more.next } : g)))
            }}
          />
        )
      }
    })
  return <ItemList name={name} sections={sections} end="effort" hidden={hidden} narrow={narrow} />
}

/** Each team's sprints and backlog iteration, once Azure DevOps has said. */
function usePlannings(groups: BacklogGroup[]): Record<string, Planning | undefined> {
  const [plannings, setPlannings] = useState<Record<string, Planning>>({})
  const key = [...new Set(groups.map(teamOf))].join('\n')
  useEffect(() => {
    let live = true
    for (const team of key.split('\n').filter(Boolean)) {
      const [project, ...rest] = team.split(':')
      void attempt(() => ado.planning({ project, team: rest.join(':') })).then((p) => live && p.value && setPlannings((all) => ({ ...all, [team]: p.value })))
    }
    return () => {
      live = false
    }
  }, [key])
  return plannings
}

const groupOf = (groups: BacklogGroup[], item: WorkItem) => groups.find((g) => g.items.some((i) => i.id === item.id))

/** The index a rank gives among a section's other rows: null past what is loaded, -1 next to a row that is gone. */
function spot(group: BacklogGroup, item: WorkItem, at: Rank): number | null {
  const others = group.items.filter((i) => i.id !== item.id)
  if (at === 'top') return 0
  if (at === 'bottom') return group.next ? null : others.length
  const n = others.findIndex((i) => i.id === ('before' in at ? at.before : at.after))
  return n === -1 ? -1 : 'before' in at ? n : n + 1
}

/** The sections with the work item at `index` of section `to` (out of sight when null), and their counts. */
function placed(groups: BacklogGroup[], item: WorkItem, to: string, index: number | null): BacklogGroup[] {
  return groups.map((g) => {
    const had = g.items.some((i) => i.id === item.id)
    const items = g.items.filter((i) => i.id !== item.id)
    if (g.id === to) {
      if (index !== null && index !== -1) items.splice(index, 0, item)
      return { ...g, items, total: had ? g.total : g.total + 1 }
    }
    return had ? { ...g, items, total: g.total - 1 } : g
  })
}
