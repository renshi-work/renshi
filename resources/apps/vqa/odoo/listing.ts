import { addDays, differenceInCalendarDays, endOfWeek, format, parseISO, startOfDay } from 'date-fns'
import { STATES, type Base, type Choice, type Column, type DeadlineBucket, type Facet, type Filters, type Group, type Query, type Stage, type State, type Task, type View } from './types'

/**
 * What the pages and server.ts share about lists, with no request in it (data.ts and tasks.ts ask Odoo).
 *
 * A view is a tab: what it keeps is in the app's database (server.ts), what the user changed on it since is in its
 * path, so a page reached with Back, or added to the sidebar, shows the same list:
 *
 *   /views/mine                                as saved
 *   /views/mine?filter=state:changes_requested other filters in place of the tab's (repeated; `filter=` alone = none)
 *   /views/all?q=tax                           other words in place of the tab's
 *   /views/mine?layout=columns                 the other layout
 */

export const DEFAULT_VIEWS = ['mine', 'board', 'deadlines', 'all'] as const
export const isDefault = (view: Pick<View, 'id'>) => (DEFAULT_VIEWS as readonly string[]).includes(view.id)

export const FACETS: Record<Facet, string> = {
  project: 'Project',
  stage: 'Stage',
  state: 'State',
  assignee: 'Assignee',
  customer: 'Customer',
  tag: 'Tag',
  milestone: 'Milestone',
  deadline: 'Deadline',
  company: 'Company'
}
const FACET_KEYS = Object.keys(FACETS) as Facet[]

/** The filters a tab offers: Company only with several companies; Deadlines lists only tasks that have one. */
export const facetsOf = (q: Pick<Query, 'base'>, companies: number) =>
  FACET_KEYS.filter((f) => (f !== 'company' || companies > 1) && !(q.base === 'deadlines' && f === 'deadline'))

export const activeFacets = (filters: Filters) => FACET_KEYS.filter((f) => filters[f]?.length)

/** A query as text, the same for the same list whatever the order its filters were ticked in. */
export const queryKey = (q: Query) => JSON.stringify([q.base, q.text.trim(), activeFacets(q.filters).map((f) => [f, [...q.filters[f]!].sort()])])

/** What the page at `search` lists: the view, with the changes the path holds. */
export function readQuery(view: View, search: string): Query & { layout: View['layout']; group: Group } {
  const s = new URLSearchParams(search)
  const filters: Filters = {}
  for (const entry of s.getAll('filter')) {
    const at = entry.indexOf(':')
    const facet = entry.slice(0, at) as Facet
    if (FACET_KEYS.includes(facet)) filters[facet] = [...(filters[facet] ?? []), entry.slice(at + 1)]
  }
  const layout = s.get('layout') === 'columns' || s.get('layout') === 'list' ? (s.get('layout') as View['layout']) : view.layout
  const group = (s.get('group') as Group | null) ?? view.group
  return { base: view.base, text: s.get('q') ?? view.text, filters: s.has('filter') ? filters : view.filters, layout, group }
}

// Lighter than URLSearchParams' encoding, so the path stays readable.
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/gi, ':')

/** The query string that shows `q` on the tab: empty when it is what the tab keeps. */
export function querySearch(view: View, q: Query & Partial<Pick<View, 'layout' | 'group'>>): string {
  const parts: string[] = []
  if (q.text.trim() !== view.text.trim()) parts.push(`q=${enc(q.text.trim())}`)
  if (queryKey({ ...q, text: '' }) !== queryKey({ ...view, text: '' })) {
    const values = activeFacets(q.filters).flatMap((f) => q.filters[f]!.map((v) => `filter=${enc(`${f}:${v}`)}`))
    parts.push(...(values.length ? values : ['filter=']))
  }
  if (q.layout && q.layout !== view.layout) parts.push(`layout=${q.layout}`)
  if (q.group && q.group !== view.group) parts.push(`group=${q.group}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** Whether a filter or a word narrows the list, the projects aside: they say where to look. */
export const narrowed = (q: Query) => !!q.text.trim() || activeFacets(q.filters).some((f) => f !== 'project')

/** A task's number typed or pasted in a search: "#4812" (or "4812" alone) opens the task. */
export const taskNumber = (text: string) => {
  const n = /^#?(\d{1,9})$/.exec(text.trim())?.[1]
  return n ? Number(n) : undefined
}

const WORDS: Record<string, string> = { 'assignee:me': 'Me', 'assignee:none': 'No one', 'milestone:none': 'No milestone' }
export const DEADLINES: Record<DeadlineBucket, string> = { overdue: 'Overdue', today: 'Today', week: 'This week', 'next-week': 'Next week', later: 'Later', none: 'No deadline' }

/** Values that say what they are; the others (a project, a person, a tag) are ids, named by `choices`. */
export const isNamed = (facet: Facet, value: string) => ['stage', 'state', 'deadline'].includes(facet) || `${facet}:${value}` in WORDS
export function valueName(facet: Facet, value: string, choices: Choice[] | undefined): string {
  if (`${facet}:${value}` in WORDS) return WORDS[`${facet}:${value}`]
  if (facet === 'state') return STATES[value as State] ?? value
  if (facet === 'deadline') return DEADLINES[value as DeadlineBucket] ?? value
  if (facet === 'stage') return value
  if (!choices) return '…'
  return choices.find((c) => c.value === value)?.label ?? value
}

/** List or columns: Deadlines is buckets and All tasks a search; the others may be both. */
export const hasColumns = (view: Pick<View, 'base' | 'id'>) => view.base !== 'deadlines' && view.id !== 'all'

// ---- deadlines ----

/** The local day of a deadline ('YYYY-MM-DD' or an ISO date and time). */
export const deadlineDay = (deadline: string) => startOfDay(parseISO(deadline))

/** Where a deadline falls, today being `now`'s day. Weeks start on Monday. */
export function bucketOf(deadline: string | undefined, now = new Date()): DeadlineBucket {
  if (!deadline) return 'none'
  const days = differenceInCalendarDays(deadlineDay(deadline), now)
  if (days < 0) return 'overdue'
  if (days === 0) return 'today'
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 })
  const day = deadlineDay(deadline)
  if (day <= weekEnd) return 'week'
  if (day <= addDays(weekEnd, 7)) return 'next-week'
  return 'later'
}

/** The days a bucket covers, as [from, until) local midnights; open ends are undefined. */
export function bucketRange(bucket: Exclude<DeadlineBucket, 'none'>, now = new Date()): [Date | undefined, Date | undefined] {
  const today = startOfDay(now)
  const nextMonday = addDays(startOfDay(endOfWeek(now, { weekStartsOn: 1 })), 1)
  switch (bucket) {
    case 'overdue':
      return [undefined, today]
    case 'today':
      return [today, addDays(today, 1)]
    case 'week':
      return [addDays(today, 1), nextMonday]
    case 'next-week':
      return [nextMonday, addDays(nextMonday, 7)]
    case 'later':
      return [addDays(nextMonday, 7), undefined]
  }
}

/** "Dec 12", "Mon", "Today": a deadline on a card. */
export function deadlineLabel(deadline: string, now = new Date()): string {
  const days = differenceInCalendarDays(deadlineDay(deadline), now)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  return format(deadlineDay(deadline), days > 0 && days < 7 ? 'EEE' : 'MMM d')
}

// ---- groups and columns ----

/** The order of states in a list grouped by state: work under way first. */
const STATE_ORDER: State[] = ['changes_requested', 'in_progress', 'waiting', 'approved', 'done', 'canceled']

export interface TaskGroup {
  id: string
  label: string
  tasks: Task[]
}

/** A list's groups. By project: the nearest deadline first in each (My tasks). */
/** `stageOrder`: the stages' names in Odoo's order (`mergeStages`), for groups by stage; those it misses come after. */
export function groupTasks(tasks: Task[], group: Group, stageOrder: string[] = []): TaskGroup[] {
  if (group === 'none') return [{ id: 'all', label: '', tasks }]
  const groups = new Map<string, TaskGroup>()
  const keyOf = (t: Task): [string, string] => {
    switch (group) {
      case 'project':
        return [String(t.project?.id ?? 0), t.project?.name ?? 'No project']
      case 'stage':
        return [t.stage?.name ?? '', t.stage?.name ?? 'No stage']
      case 'state':
        return [t.state, STATES[t.state]]
      case 'deadline': {
        const b = bucketOf(t.deadline)
        return [b, DEADLINES[b]]
      }
    }
  }
  for (const t of tasks) {
    const [id, label] = keyOf(t)
    const g = groups.get(id) ?? { id, label, tasks: [] }
    g.tasks.push(t)
    groups.set(id, g)
  }
  const out = [...groups.values()]
  if (group === 'state') out.sort((a, b) => STATE_ORDER.indexOf(a.id as State) - STATE_ORDER.indexOf(b.id as State))
  if (group === 'deadline') out.sort((a, b) => Object.keys(DEADLINES).indexOf(a.id) - Object.keys(DEADLINES).indexOf(b.id))
  if (group === 'project') out.sort((a, b) => (a.id === '0' ? 1 : b.id === '0' ? -1 : a.label.localeCompare(b.label)))
  if (group === 'stage') {
    const rank = (id: string) => (id === '' ? Infinity : stageOrder.includes(id) ? stageOrder.indexOf(id) : stageOrder.length)
    out.sort((a, b) => rank(a.id) - rank(b.id))
  }
  return out
}

/** Nearest deadline first, those without last, then the newest. */
export const byDeadline = (a: Task, b: Task) =>
  (a.deadline ? deadlineDay(a.deadline).getTime() : Infinity) - (b.deadline ? deadlineDay(b.deadline).getTime() : Infinity) || b.id - a.id

/**
 * The projects' stages as columns: those of the same name are one, in the order of their lowest sequence (then the
 * first seen). A column is folded when every stage in it is.
 */
export function mergeStages(stages: Stage[]): Column[] {
  const sorted = [...stages].sort((a, b) => a.sequence - b.sequence || a.id - b.id)
  const columns = new Map<string, Column>()
  for (const s of sorted) {
    const key = s.name.trim().toLowerCase()
    const c = columns.get(key) ?? { name: s.name, stageIds: [], projectIds: [], folded: true }
    c.stageIds.push(s.id)
    for (const p of s.projectIds) if (!c.projectIds.includes(p)) c.projectIds.push(p)
    c.folded &&= s.folded
    columns.set(key, c)
  }
  return [...columns.values()]
}

/** The stage of `column` a task of `projectId` goes to when dropped there; none = it cannot go there. */
export const stageFor = (column: Column, projectId: number | undefined, stages: Stage[]) =>
  projectId === undefined ? undefined : stages.find((s) => column.stageIds.includes(s.id) && s.projectIds.includes(projectId))

/** A key press the page's shortcuts may take: not typed in a field, no menu or dialog open, no modifier. */
export function shortcutKey(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  const t = e.target as HTMLElement | null
  if (t?.closest(`input, textarea, select, [contenteditable="true"]${e.key === 'Enter' ? ', button, [role="button"]' : ''}`)) return false
  return !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')
}

/** A default view's base by its id; a user's view keeps the base it was made from. */
export const baseOf = (id: string): Base => ((DEFAULT_VIEWS as readonly string[]).includes(id) ? (id as Base) : 'all')
