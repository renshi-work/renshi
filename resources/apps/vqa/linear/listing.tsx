import type { ReactNode } from 'react'
import { BoxIcon, UsersIcon } from 'lucide-react'
import { PRIORITIES, priorityRank, type Issue, type Tab } from './data'
import { NONE, type Kind } from './options'
import { PriorityIcon, StateIcon, UserAvatar } from './parts'

/**
 * The issue list as a path: everything that shapes it (tab, closed issues, grouping, ordering,
 * filters, search) lives in the query of `/issues`, so a view or a link rebuilds the same list.
 * Params equal to their default are left out, so the plain list is just `/issues`.
 *
 *   tab=assigned|created|subscribed|all     (default assigned)
 *   closed=1                                (closed issues shown; default hidden)
 *   group=status|priority|assignee|project|team|none   (default status)
 *   order=priority|updated|created|due      (default priority)
 *   filter=<facet>:<value>                  (repeated; facets status, priority, assignee, label, project, team)
 *   q=<text>                                (the search field)
 */

export type Grouping = 'status' | 'priority' | 'assignee' | 'project' | 'team' | 'none'
export type Ordering = 'priority' | 'updated' | 'created' | 'due'
export type FilterKey = 'status' | 'priority' | 'assignee' | 'label' | 'project' | 'team'
export type Filters = Partial<Record<FilterKey, string[]>>
export type Group = { key: string; name: string; icon?: ReactNode; issues: Issue[] }

export interface ListParams {
  tab: Tab
  closed: boolean
  grouping: Grouping
  ordering: Ordering
  filters: Filters
  q: string
}

export const TABS: { value: Tab; name: string }[] = [
  { value: 'assigned', name: 'Assigned' },
  { value: 'created', name: 'Created' },
  { value: 'subscribed', name: 'Subscribed' },
  { value: 'all', name: 'All issues' }
]

const GROUPINGS: Grouping[] = ['status', 'priority', 'assignee', 'project', 'team', 'none']
const ORDERINGS: Ordering[] = ['priority', 'updated', 'created', 'due']

export const DEFAULT_LIST: ListParams = { tab: 'assigned', closed: false, grouping: 'status', ordering: 'priority', filters: {}, q: '' }

export const FILTER_NAMES: Record<FilterKey, string> = { status: 'Status', priority: 'Priority', assignee: 'Assignee', label: 'Label', project: 'Project', team: 'Team' }
const FILTER_KEYS = Object.keys(FILTER_NAMES) as FilterKey[]

// Priorities read as words in the path (filter=priority:urgent), the facet's key is Linear's number.
const PRIORITY_WORDS = ['none', 'urgent', 'high', 'medium', 'low']
const valueToPath = (k: FilterKey, v: string) => (k === 'priority' ? (PRIORITY_WORDS[Number(v)] ?? v) : v)
const valueFromPath = (k: FilterKey, v: string) => (k === 'priority' && PRIORITY_WORDS.includes(v) ? String(PRIORITY_WORDS.indexOf(v)) : v)

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

/** The list a query string asks for; unknown values fall back to the defaults. */
export function readList(search: string): ListParams {
  const s = new URLSearchParams(search)
  const filters: Filters = {}
  for (const f of s.getAll('filter')) {
    const at = f.indexOf(':')
    if (at < 0) continue
    const k = f.slice(0, at) as FilterKey
    if (!FILTER_KEYS.includes(k)) continue
    const v = valueFromPath(k, f.slice(at + 1))
    if (!filters[k]?.includes(v)) filters[k] = [...(filters[k] ?? []), v]
  }
  return {
    tab: pick(s.get('tab'), TABS.map((t) => t.value), DEFAULT_LIST.tab),
    closed: s.get('closed') === '1',
    grouping: pick(s.get('group'), GROUPINGS, DEFAULT_LIST.grouping),
    ordering: pick(s.get('order'), ORDERINGS, DEFAULT_LIST.ordering),
    filters,
    q: s.get('q') ?? ''
  }
}

// Lighter than URLSearchParams' encoding, so the path stays readable: spaces as +, ":" and "," as is.
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/gi, ':').replace(/%2C/gi, ',')

/** The query string of a list ("" for the default one), always in the same order. */
export function listSearch(p: ListParams): string {
  const parts: string[] = []
  if (p.tab !== DEFAULT_LIST.tab) parts.push(`tab=${p.tab}`)
  if (p.closed) parts.push('closed=1')
  if (p.grouping !== DEFAULT_LIST.grouping) parts.push(`group=${p.grouping}`)
  if (p.ordering !== DEFAULT_LIST.ordering) parts.push(`order=${p.ordering}`)
  for (const k of FILTER_KEYS) for (const v of p.filters[k] ?? []) parts.push(`filter=${enc(`${k}:${valueToPath(k, v)}`)}`)
  if (p.q) parts.push(`q=${enc(p.q)}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** What an issue link carries in its history entry: the query of the list it was opened from (previous / next follow it). */
export type IssueLinkState = { list?: string } | null

// Linear's list order: triage, work in progress (latest stage first), to do, backlog, then closed.
const STATUS_ORDER = ['triage', 'started', 'unstarted', 'backlog', 'completed', 'canceled', 'duplicate']

/** The value(s) of an issue for a filter or a grouping, with a display name and icon. */
export function facet(i: Issue, key: FilterKey | Grouping): { key: string; name: string; icon?: ReactNode }[] {
  switch (key) {
    case 'status':
      return [{ key: i.state.name, name: i.state.name, icon: <StateIcon type={i.state.type} /> }]
    case 'priority':
      return [{ key: String(i.priority), name: PRIORITIES[i.priority].label, icon: <PriorityIcon priority={i.priority} /> }]
    case 'assignee':
      return [{ key: i.assignee?.id ?? NONE, name: i.assignee?.name ?? 'No assignee', icon: <UserAvatar user={i.assignee} /> }]
    case 'project':
      return [{ key: i.project?.id ?? NONE, name: i.project?.name ?? 'No project', icon: <BoxIcon className="size-4" /> }]
    case 'team':
      return [{ key: i.team.key, name: i.team.name, icon: <UsersIcon className="size-4" /> }]
    case 'label':
      return i.labels.length ? i.labels.map((l) => ({ key: l.name, name: l.name })) : [{ key: NONE, name: 'No label' }]
    default:
      return [{ key: 'all', name: 'All issues' }]
  }
}

export function groupRank(g: FilterKey | Grouping, i: Issue): number {
  if (g === 'status') return STATUS_ORDER.indexOf(i.state.type) * 10000 - (i.state.type === 'started' ? i.state.position : -i.state.position)
  if (g === 'priority') return priorityRank(i.priority)
  return 0
}

function compare(o: Ordering) {
  return (a: Issue, b: Issue) => {
    if (o === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || b.updatedAt.localeCompare(a.updatedAt)
    if (o === 'created') return b.createdAt.localeCompare(a.createdAt)
    if (o === 'due') return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.updatedAt.localeCompare(a.updatedAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  }
}

/** The issues the search and the filters keep. */
export function filterIssues(all: Issue[], p: ListParams): Issue[] {
  const q = p.q.trim().toLowerCase()
  return all.filter(
    (i) =>
      (!q || (i.identifier + ' ' + i.title).toLowerCase().includes(q)) &&
      FILTER_KEYS.every((k) => !p.filters[k]?.length || facet(i, k).some((f) => p.filters[k]!.includes(f.key)))
  )
}

export function groupIssues(shown: Issue[], grouping: Grouping, ordering: Ordering): Group[] {
  const map = new Map<string, Group & { rank: number }>()
  for (const i of shown) {
    const f = facet(i, grouping)[0]
    const g = map.get(f.key) ?? { ...f, issues: [], rank: groupRank(grouping, i) }
    g.issues.push(i)
    g.rank = Math.min(g.rank, groupRank(grouping, i))
    map.set(f.key, g)
  }
  const out = [...map.values()].sort((a, b) => a.rank - b.rank || (a.key === NONE ? 1 : b.key === NONE ? -1 : a.name.localeCompare(b.name)))
  for (const g of out) g.issues.sort(compare(ordering))
  return out
}

/** Which groups are folded is kept per grouping. */
export const foldKey = (grouping: Grouping, g: { key: string }) => grouping + ':' + g.key

/** The issues on screen, in order: the open groups' rows. */
export const visibleIssues = (groups: Group[], grouping: Grouping, folded: string[]) =>
  groups.flatMap((g) => (folded.includes(foldKey(grouping, g)) ? [] : g.issues))

/** The list's issues in the order the list shows them, for previous / next on an issue page. */
export function listOrder(all: Issue[], p: ListParams, folded: string[]): Issue[] {
  return visibleIssues(groupIssues(filterIssues(all, p), p.grouping, p.ordering), p.grouping, folded)
}

/** s/p/a/l/m/e: open that property's picker, as in Linear. */
const KIND_COMMANDS: { kind: Kind; key: string; label: string; icon: string }[] = [
  { kind: 'status', key: 's', label: 'Change status', icon: 'circle-dot' },
  { kind: 'priority', key: 'p', label: 'Change priority', icon: 'signal-high' },
  { kind: 'assignee', key: 'a', label: 'Assign to…', icon: 'user' },
  { kind: 'labels', key: 'l', label: 'Change labels', icon: 'tag' },
  { kind: 'project', key: 'm', label: 'Move to project', icon: 'box' },
  { kind: 'estimate', key: 'e', label: 'Change estimate', icon: 'triangle' }
]

/** The pickers as `useCommands` commands, each opening its own. */
export const kindCommands = (pick: (kind: Kind) => void) =>
  KIND_COMMANDS.map((c) => ({ id: c.kind, label: c.label, icon: c.icon, keys: c.key, run: () => pick(c.kind) }))
