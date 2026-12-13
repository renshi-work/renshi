import { differenceInCalendarDays, format, isSameMonth } from 'date-fns'
import { toneOf, type Choice, type Facet, type Filters, type Query, type Sprint, type State, type Tone, type View, type WorkItem } from './types'

/**
 * A view is a tab: what it keeps is in the app's database (server.ts), what the user changed on it since is in its
 * path, so a page reached with Back, or added to the sidebar, shows the same list:
 *
 *   /views/sprint                              as saved
 *   /views/sprint?filter=assignee:me           other filters in place of the tab's (repeated; `filter=` alone = none)
 *   /views/sprint?q=login                      other words in place of the tab's
 */

export const FACETS: Record<Facet, string> = {
  project: 'Project',
  type: 'Type',
  state: 'State',
  assignee: 'Assigned to',
  area: 'Area',
  iteration: 'Iteration',
  tag: 'Tag',
  creator: 'Created by'
}
const FACET_KEYS = Object.keys(FACETS) as Facet[]

/** The backlog is what nobody finished, the sprint tab one sprint: those would say nothing there. */
export const facetsOf = (q: Query) => FACET_KEYS.filter((f) => !(q.base === 'backlog' && (f === 'iteration' || f === 'state')) && !(q.base === 'mine' && f === 'assignee'))

/** Filters whose choices may be thousands (people, tags): searched in Azure DevOps as the user types, the first ones listed until Load all. */
export const SEARCHED_FACETS: Facet[] = ['assignee', 'creator', 'tag']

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

const WORDS: Record<string, string> = { 'assignee:me': 'Me', 'assignee:none': 'No one', 'creator:me': 'Me', 'iteration:@current': 'Current sprint' }
/** Values that say what they are; people are unique names, named by Azure DevOps' choices. */
export const isNamed = (facet: Facet, value: string) => ['project', 'type', 'state', 'tag'].includes(facet) || `${facet}:${value}` in WORDS
export function valueName(facet: Facet, value: string, choices: Choice[] | undefined): string {
  if (isNamed(facet, value)) return WORDS[`${facet}:${value}`] ?? value
  // A path reads by its last part.
  if (facet === 'area' || facet === 'iteration') return choices?.find((c) => c.value === value)?.label.split('\\').pop() ?? value.split('\\').pop() ?? value
  if (!choices) return value.split('@')[0]
  return choices.find((c) => c.value === value)?.label ?? value
}

/** List or columns: what is grouped by state. The backlog is ranked and All work items is a search: they stay lists. */
export const hasColumns = (view: View) => view.base !== 'backlog' && view.id !== 'all'
export const isDefault = (view: View) => ['mine', 'sprint', 'backlog', 'all'].includes(view.id)

// Work under way first: that is what a list is opened for.
const TONE_ORDER: Tone[] = ['doing', 'todo', 'done']

export interface StateGroup {
  state: State
  items: WorkItem[]
}

/** The work items by state name (each process may have its own "Active"), work under way first. */
export function listGroups(items: WorkItem[]): StateGroup[] {
  const groups = new Map<string, StateGroup>()
  for (const item of items) {
    const group = groups.get(item.state.name) ?? { state: item.state, items: [] }
    group.items.push(item)
    groups.set(item.state.name, group)
  }
  const CATS = ['Proposed', 'InProgress', 'Resolved', 'Completed', 'Removed']
  return [...groups.values()].sort(
    (a, b) =>
      TONE_ORDER.indexOf(toneOf(a.state.category)) - TONE_ORDER.indexOf(toneOf(b.state.category)) || CATS.indexOf(a.state.category) - CATS.indexOf(b.state.category) || a.state.name.localeCompare(b.state.name)
  )
}

/** The board's columns: Azure DevOps' state categories, Resolved only when some state has it. */
export const COLUMNS: { category: State['category']; name: string }[] = [
  { category: 'Proposed', name: 'Proposed' },
  { category: 'InProgress', name: 'In progress' },
  { category: 'Resolved', name: 'Resolved' },
  { category: 'Completed', name: 'Completed' }
]

/** A key press the page's shortcuts may take: not typed in a field, no menu or dialog open, no modifier. */
export function shortcutKey(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  const t = e.target as HTMLElement | null
  if (t?.closest(`input, textarea, select, [contenteditable="true"]${e.key === 'Enter' ? ', button, [role="button"]' : ''}`)) return false
  return !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')
}

// ---- sprints in words ----

/** "6 days left", "starts Dec 15". */
export function sprintLeft(s: Sprint): string | undefined {
  if (s.timeFrame === 'future') return s.start ? `starts ${format(s.start, 'MMM d')}` : undefined
  if (!s.end) return undefined
  const days = differenceInCalendarDays(s.end, new Date())
  if (days < 0) return `ended ${format(s.end, 'MMM d')}`
  return days === 0 ? 'last day' : `${days} day${days === 1 ? '' : 's'} left`
}

/** "Dec 1 – 12", "Nov 27 – Dec 10". */
export function sprintDates(s: Sprint): string | undefined {
  if (!s.start || !s.end) return undefined
  return `${format(s.start, 'MMM d')} – ${format(s.end, isSameMonth(s.start, s.end) ? 'd' : 'MMM d')}`
}
