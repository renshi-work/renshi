import { differenceInCalendarDays, format, isSameMonth, isThisYear, parseISO, startOfDay } from 'date-fns'
import { toneOf, type Choice, type Facet, type Filters, type Grouping, type ItemType, type Person, type Query, type Sort, type SortBy, type Sprint, type State, type StateColumn, type Tone, type View, type WorkItem } from './types'

/**
 * A view is a tab: what it keeps is in the app's database (server.ts), what the user changed on it since is in its
 * path, so a page reached with Back, or added to the sidebar, shows the same list. Its path is its name:
 *
 *   /views/my-sprint                           as saved
 *   /views/my-sprint?filter=assignee:me        other filters in place of the tab's (repeated; `filter=` alone = none)
 *   /views/my-sprint?q=login                   other words in place of the tab's
 */

export const FACETS: Record<Facet, string> = {
  project: 'Project',
  type: 'Type',
  state: 'State',
  parent: 'Parent',
  assignee: 'Assigned to',
  area: 'Area',
  iteration: 'Iteration',
  tag: 'Tag',
  creator: 'Created by'
}
const FACET_KEYS = Object.keys(FACETS) as Facet[]

/** The backlog is what nobody finished, outside the sprints: those would say nothing there. */
export const facetsOf = (q: Query) => FACET_KEYS.filter((f) => !(q.base === 'backlog' && (f === 'iteration' || f === 'state')))

/** Filters whose choices may be thousands (parents, people, tags): the first ones listed until Load all, every match once the user types (searched in Azure DevOps). */
export const SEARCHED_FACETS: Facet[] = ['parent', 'assignee', 'creator', 'tag']

export const activeFacets = (filters: Filters) => FACET_KEYS.filter((f) => filters[f]?.length)

/** A query as text, the same for the same list whatever the order its filters were ticked in. */
export const queryKey = (q: Query) => JSON.stringify([q.base, q.adoQuery?.id, q.text.trim(), activeFacets(q.filters).map((f) => [f, [...q.filters[f]!].sort()])])

/** What the page at `search` lists: the view, with the changes the path holds. */
export function readQuery(view: View, search: string): Query {
  const s = new URLSearchParams(search)
  const filters: Filters = {}
  for (const entry of s.getAll('filter')) {
    const at = entry.indexOf(':')
    const facet = entry.slice(0, at) as Facet
    if (at > 0 && FACET_KEYS.includes(facet)) filters[facet] = [...(filters[facet] ?? []), entry.slice(at + 1)]
  }
  return { base: view.base, adoQuery: view.adoQuery, text: s.get('q') ?? view.text, filters: s.has('filter') ? filters : view.filters }
}

// Lighter than URLSearchParams' encoding, so the path stays readable.
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/gi, ':').replace(/%5C/gi, '\\').replace(/%40/g, '@')

/** The query string that shows `q` on the tab: empty when it is what the tab keeps. */
export function querySearch(view: View, q: Query): string {
  const parts: string[] = []
  if (q.text.trim() !== view.text.trim()) parts.push(`q=${enc(q.text.trim())}`)
  if (queryKey({ ...q, text: '' }) !== queryKey({ ...view, text: '' })) {
    const values = activeFacets(q.filters).flatMap((f) => q.filters[f]!.map((v) => `filter=${enc(`${f}:${v}`)}`))
    parts.push(...(values.length ? values : ['filter=']))
  }
  return parts.length ? `?${parts.join('&')}` : ''
}

/** Whether a filter or a word narrows the list, the projects aside: they say where to look. */
export const narrowed = (q: Query) => !!q.text.trim() || activeFacets(q.filters).some((f) => f !== 'project')

const WORDS: Record<string, string> = { 'assignee:me': 'Me', 'assignee:none': 'No one', 'creator:me': 'Me', 'iteration:@current': 'Current sprint', 'state:@open': 'Not done' }
/** Values that say what they are; people are unique names, named by Azure DevOps' choices. */
export const isNamed = (facet: Facet, value: string) => ['project', 'type', 'state', 'tag'].includes(facet) || `${facet}:${value}` in WORDS
export function valueName(facet: Facet, value: string, choices: Choice[] | undefined): string {
  if (isNamed(facet, value)) return WORDS[`${facet}:${value}`] ?? value
  // A path reads by its last part.
  if (facet === 'area' || facet === 'iteration') return choices?.find((c) => c.value === value)?.label.split('\\').pop() ?? value.split('\\').pop() ?? value
  if (facet === 'parent') return choices?.find((c) => c.value === value)?.label ?? `#${value}`
  if (!choices) return value.split('@')[0]
  return choices.find((c) => c.value === value)?.label ?? value
}

/** List or columns: what is grouped by state. The backlog is ranked: it stays a list. */
export const hasColumns = (view: View) => view.base !== 'backlog'

// ---- views by name ----

/** A name as a path: "Bugs to check (web)" is `bugs-to-check-web`. Empty when it has no letter or digit. */
export const slugOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
/** What a view's path says: its name, else (a name of signs only) its id. */
export const viewSlug = (view: Pick<View, 'id' | 'name'>) => slugOf(view.name) || view.id
export const viewPath = (view: Pick<View, 'id' | 'name'>) => `/views/${encodeURIComponent(viewSlug(view))}`
/** The view a path names: by its name, else by its id (a link made before views were named in their path). */
export const findView = (views: View[], slug: string) => views.find((v) => viewSlug(v) === slug) ?? views.find((v) => v.id === slug)
/** Whether another view has the name, as its path reads: two views never share a path. */
export const nameTaken = (views: View[], name: string, except?: string) => !!slugOf(name) && views.some((v) => v.id !== except && viewSlug(v) === slugOf(name))
/** The name, or with a number after it when another view has it: "Backlog 2". */
export function freeName(views: View[], name: string): string {
  let n = 1
  while (nameTaken(views, n === 1 ? name : `${name} ${n}`)) n++
  return n === 1 ? name : `${name} ${n}`
}

// ---- groups ----

/**
 * The choices of Group by. A board's columns are the states: there it groups in lanes, and State means none. Parent
 * is a board's lanes only: a list shows its hierarchy instead (Show hierarchy), and there Parent means none.
 */
export const GROUPS: Record<Grouping, string> = { state: 'State', parent: 'Parent', type: 'Type', assignee: 'Assigned to', none: 'None' }
/** The backlog is ranked, in its sprints: it groups nothing else. */
export const canGroup = (view: View) => view.base !== 'backlog'
/** What a board's lanes are: none when it groups by state. */
export const lanesOf = (group: Grouping): Exclude<Grouping, 'state'> => (group === 'state' ? 'none' : group)
/** What a list's sections are: none when it groups by parent (a board's lanes). */
export const sectionsOf = (group: Grouping): Exclude<Grouping, 'parent'> => (group === 'parent' ? 'none' : group)

// Work under way first: that is what a list is opened for.
const TONE_ORDER: Tone[] = ['doing', 'todo', 'done']
const CATS = ['Proposed', 'InProgress', 'Resolved', 'Completed', 'Removed']
// The biggest work first, as Azure DevOps' backlogs go: epics hold features, which hold stories.
const KIND_ORDER: ItemType['kind'][] = ['epic', 'feature', 'story', 'issue', 'bug', 'task', 'test', 'other']

/** Work items with something in common: a state, a parent (`none`: none), a type, a person (`null`: no one). */
export interface ItemGroup {
  key: string
  items: WorkItem[]
  state?: State
  /** By parent: its id, or `none`. */
  parent?: number | 'none'
  type?: ItemType
  person?: Person | null
}

/**
 * How far a row of a hierarchy is from the left, by its depth: 1.75rem a level, deeper ones as far as the eighth. Whole
 * class names, so the app's CSS has them.
 */
const INDENTS = ['ps-3', 'ps-10', 'ps-17', 'ps-24', 'ps-31', 'ps-38', 'ps-45', 'ps-52']
export const indent = (depth: number) => INDENTS[Math.min(Math.max(depth, 0), INDENTS.length - 1)]

/** A line of a hierarchy: a work item of the list, or (no `item`) a parent the list lacks, heading what is under it. */
export interface TreeRow {
  id: number
  /** 0 under the tree's heading. */
  depth: number
  item?: WorkItem
  /** The list's work items under it, itself included. */
  count: number
}
/** Everything under one ancestor the list lacks (`root`), or (`none`) the list's work items with no parent known, and theirs. */
export interface Tree {
  root: number | 'none'
  count: number
  rows: TreeRow[]
}

/**
 * The list's work items as Azure DevOps' hierarchy: under its topmost known ancestor, each one below its parent, at
 * whatever depth (features, sub-features, then stories). The parents the list lacks head what is under them. Each
 * level in the order the list meets its work items; the trees with no parent last. `parentOf`: the parents read so far.
 */
export function itemTree(items: WorkItem[], parentOf: (id: number) => WorkItem | undefined): Tree[] {
  const listed = new Map(items.map((i) => [i.id, i]))
  const children = new Map<number | 'none', number[]>()
  const first = new Map<number, number>()
  const count = new Map<number, number>()
  for (const [n, item] of items.entries()) {
    // Up from the work item to the first ancestor whose parent is not known.
    const path = new Set<number>()
    for (let id: number | undefined = item.id; id !== undefined && !path.has(id); ) {
      path.add(id)
      if (!first.has(id)) {
        const up = (listed.get(id) ?? parentOf(id))?.parent
        const under = up !== undefined && !path.has(up) ? up : 'none'
        children.set(under, [...(children.get(under) ?? []), id])
      }
      first.set(id, Math.min(first.get(id) ?? n, n))
      count.set(id, (count.get(id) ?? 0) + 1)
      id = (listed.get(id) ?? parentOf(id))?.parent
    }
  }
  const byFirst = (ids: number[] = []) => [...ids].sort((a, b) => first.get(a)! - first.get(b)!)
  const rows = (ids: number[] | undefined, depth: number): TreeRow[] =>
    byFirst(ids).flatMap((id) => [{ id, depth, item: listed.get(id), count: count.get(id)! }, ...rows(children.get(id), depth + 1)])
  const tops = byFirst(children.get('none'))
  const lacked = tops.filter((id) => !listed.has(id))
  const loose = tops.filter((id) => listed.has(id))
  return [
    ...lacked.map((root) => ({ root, count: count.get(root)!, rows: rows(children.get(root), 0) })),
    ...(loose.length ? [{ root: 'none' as const, count: loose.reduce((sum, id) => sum + count.get(id)!, 0), rows: rows(loose, 0) }] : [])
  ]
}

/**
 * One list's work items as the hierarchy, with no headings: each ancestor the list lacks is a line (no `item`) at the
 * top, what is under it below. Each top in the order the list meets its work items, those with no parent among them.
 */
export function treeLines(items: WorkItem[], parentOf: (id: number) => WorkItem | undefined): TreeRow[] {
  const at = new Map(items.map((i, n) => [i.id, n]))
  const tops: TreeRow[][] = []
  for (const t of itemTree(items, parentOf)) {
    if (t.root !== 'none') tops.push([{ id: t.root, depth: 0, count: t.count }, ...t.rows.map((r) => ({ ...r, depth: r.depth + 1 }))])
    else for (const r of t.rows) r.depth ? tops.at(-1)!.push(r) : tops.push([r])
  }
  const first = (rows: TreeRow[]) => Math.min(...rows.map((r) => at.get(r.id) ?? Infinity))
  return tops
    .map((rows) => ({ rows, first: first(rows) }))
    .sort((a, b) => a.first - b.first)
    .flatMap((t) => t.rows)
}

/** A work item's ancestors, the topmost first, as far as they were read. */
export function ancestorsOf(id: number, parentOf: (id: number) => WorkItem | undefined): WorkItem[] {
  const out: WorkItem[] = []
  for (let up = parentOf(id)?.parent; up !== undefined && !out.some((a) => a.id === up) && up !== id; ) {
    const found = parentOf(up)
    if (!found) break
    out.unshift(found)
    up = found.parent
  }
  return out
}

/** Groups by parent in the hierarchy's order: a sub-feature's after its feature's, those with no parent last. */
export function inTreeOrder(groups: ItemGroup[], items: WorkItem[], parentOf: (id: number) => WorkItem | undefined): ItemGroup[] {
  const order = itemTree(items, parentOf).flatMap((t) => [t.root, ...t.rows.map((r) => r.id)])
  const at = (group: ItemGroup) => (group.parent === 'none' ? Infinity : order.indexOf(group.parent!))
  return [...groups].sort((a, b) => at(a) - at(b))
}

/**
 * Work items in groups, each in the list's order. By state name (each process may have its own "Active"), work under
 * way first; by parent, in the order the list meets them, those with none last; by type, epics first; by person,
 * by name, no one last.
 */
export function groupItems(items: WorkItem[], by: Exclude<Grouping, 'none'>): ItemGroup[] {
  const groups = new Map<string, ItemGroup>()
  for (const item of items) {
    const [key, group]: [string, Omit<ItemGroup, 'items' | 'key'>] =
      by === 'state'
        ? [item.state.name, { state: item.state }]
        : by === 'parent'
          ? [String(item.parent ?? 'none'), { parent: item.parent ?? 'none' }]
          : by === 'type'
            ? [item.type.name, { type: item.type }]
            : [item.assignee?.unique ?? '', { person: item.assignee }]
    const found = groups.get(key) ?? { key, items: [], ...group }
    found.items.push(item)
    groups.set(key, found)
  }
  const all = [...groups.values()]
  if (by === 'state')
    return all.sort(
      (a, b) =>
        TONE_ORDER.indexOf(toneOf(a.state!.category)) - TONE_ORDER.indexOf(toneOf(b.state!.category)) || CATS.indexOf(a.state!.category) - CATS.indexOf(b.state!.category) || a.state!.name.localeCompare(b.state!.name)
    )
  if (by === 'parent') return [...all.filter((g) => g.parent !== 'none'), ...all.filter((g) => g.parent === 'none')]
  if (by === 'type') return all.sort((a, b) => KIND_ORDER.indexOf(a.type!.kind) - KIND_ORDER.indexOf(b.type!.kind) || a.type!.name.localeCompare(b.type!.name))
  return all.sort((a, b) => Number(!a.person) - Number(!b.person) || (a.person?.name ?? '').localeCompare(b.person?.name ?? ''))
}

/** A board's column as `View.hidden` names it. */
export const stateColumn = (name: string): StateColumn => `state:${name}`

/**
 * States each name once (the first met), by category (Proposed to Removed), each category in the order they are met:
 * types given in the process' order keep it ("New", "In Refinement", "Ready", then "Active").
 */
export const statesInOrder = (states: State[]): State[] =>
  [...new Map(states.map((s) => [s.name, s] as const)).values()].map((s, at) => ({ s, at })).sort((a, b) => CATS.indexOf(a.s.category) - CATS.indexOf(b.s.category) || a.at - b.at).map(({ s }) => s)

/**
 * A board's columns, a state each: the states its types may take (`ado.boardStates`), and any other its work items are
 * in (a saved query's test case), those the view hides left out.
 */
export const boardColumns = (states: State[], items: WorkItem[], hidden: View['hidden']): State[] =>
  statesInOrder([...states, ...items.map((i) => i.state)]).filter((s) => !hidden.includes(stateColumn(s.name)))

// ---- a board's order ----

/** The choices of Sort by, each with the way it first goes when picked: the latest, the most urgent, the biggest first. */
export const SORTS: Record<SortBy, { name: string; desc: boolean }> = {
  rank: { name: 'Board order', desc: false },
  changed: { name: 'Last change', desc: true },
  created: { name: 'Created', desc: true },
  priority: { name: 'Priority', desc: false },
  severity: { name: 'Severity', desc: false },
  effort: { name: 'Effort', desc: true },
  title: { name: 'Title', desc: false },
  id: { name: 'ID', desc: true }
}
const sortValue = (item: WorkItem, by: SortBy): string | number | undefined =>
  by === 'changed' || by === 'created' ? Date.parse(item[by]) : by === 'title' ? item.title : item[by]

/**
 * Work items in a board's order. Those without the value (a story's severity, an unestimated effort) go last whichever
 * way it goes; ties keep the list's order. Board order is Azure DevOps' own: the process' rank, as its boards and
 * backlogs show it.
 */
export function sortItems(items: WorkItem[], { by, desc }: Sort): WorkItem[] {
  const at = new Map(items.map((i, n) => [i.id, n]))
  return [...items].sort((a, b) => {
    const x = sortValue(a, by)
    const y = sortValue(b, by)
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || at.get(a.id)! - at.get(b.id)!
    const order = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' }) : x - y
    return (desc ? -order : order) || at.get(a.id)! - at.get(b.id)!
  })
}

/** A key press the page's shortcuts may take: not typed in a field, no menu or dialog open, no modifier (⌥ when `alt`). */
export function shortcutKey(e: KeyboardEvent, { alt = false } = {}): boolean {
  if (e.metaKey || e.ctrlKey || (e.altKey && !alt)) return false
  const t = e.target as HTMLElement | null
  if (t?.closest(`input, textarea, select, [contenteditable="true"]${e.key === 'Enter' ? ', button, [role="button"]' : ''}`)) return false
  return !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')
}

// ---- sprints in words ----

/**
 * The day one of a sprint's dates names. Azure DevOps says them at midnight UTC ("2026-12-08T00:00:00Z"): read as an
 * instant, that is the 7th west of Greenwich.
 */
const day = (date: string) => parseISO(date.slice(0, 10))

/** "6 days left", "starts Dec 15". */
export function sprintLeft(s: Sprint): string | undefined {
  if (s.timeFrame === 'future') return s.start ? `starts ${format(day(s.start), 'MMM d')}` : undefined
  if (!s.end) return undefined
  const days = differenceInCalendarDays(day(s.end), new Date())
  if (days < 0) return `ended ${format(day(s.end), 'MMM d')}`
  return days === 0 ? 'last day' : `${days} day${days === 1 ? '' : 's'} left`
}

type Dated = { start?: string; end?: string }

const isCurrent = (s: Dated, today: Date) => !!s.start && !!s.end && day(s.start) <= today && today <= day(s.end)

/**
 * Sprints (iterations) in the order one is picked: the current ones, the one just before, those to come by date, the
 * older ones newest first (at most `older` of them), then those without dates (a year, a quarter, the project's own).
 */
export function inSprintOrder<T extends Dated>(list: T[], { older = Infinity, now = new Date() } = {}): T[] {
  const today = startOfDay(now)
  const dated = list.filter((s) => s.start && s.end)
  const at = (date: string | undefined) => day(date!).getTime()
  const current = dated.filter((s) => isCurrent(s, today)).sort((a, b) => at(a.start) - at(b.start))
  const future = dated.filter((s) => day(s.start!) > today).sort((a, b) => at(a.start) - at(b.start))
  const past = dated.filter((s) => day(s.end!) < today).sort((a, b) => at(b.end) - at(a.end))
  return [...current, ...past.slice(0, 1), ...future, ...past.slice(1, 1 + older), ...list.filter((s) => !(s.start && s.end))]
}

/** A sprint's dates, and what is left of the current one: "Dec 8 – 19 · 3 days left", "Dec 22 – Jan 2". */
export function sprintHint(s: Dated, now = new Date()): string | undefined {
  const dates = sprintDates(s)
  if (!dates || !isCurrent(s, startOfDay(now))) return dates
  const days = differenceInCalendarDays(day(s.end!), now)
  return `${dates} · ${days === 0 ? 'last day' : `${days} day${days === 1 ? '' : 's'} left`}`
}

/** "Dec 1 – 12", "Nov 27 – Dec 10", "Dec 1 – 12, 2025" (another year's). */
export function sprintDates(s: Dated): string | undefined {
  if (!s.start || !s.end) return undefined
  const [start, end] = [day(s.start), day(s.end)]
  return `${format(start, 'MMM d')} – ${format(end, isSameMonth(start, end) ? 'd' : 'MMM d')}${isThisYear(end) ? '' : format(end, ', yyyy')}`
}
