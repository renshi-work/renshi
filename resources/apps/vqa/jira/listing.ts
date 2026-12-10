import { differenceInCalendarDays, format, isSameMonth } from 'date-fns'
import type { Choice, Facet, Filters, Query, Sprint, Status, Ticket, Tone, View } from './types'

/**
 * A view is a tab: what it keeps is in the app's database (server.ts), what the user changed on it since is in its
 * path, so a page reached with Back, or added to the sidebar, shows the same list:
 *
 *   /views/sprint                              as saved
 *   /views/sprint?filter=assignee:me           other filters in place of the tab's (repeated; `filter=` alone = none)
 *   /views/sprint?q=voucher                    other words in place of the tab's
 */

export const FACETS: Record<Facet, string> = {
  space: 'Space',
  status: 'Status',
  type: 'Type',
  assignee: 'Assignee',
  reporter: 'Reporter',
  sprint: 'Sprint',
  epic: 'Epic',
  label: 'Label'
}
const FACET_KEYS = Object.keys(FACETS) as Facet[]

/** The backlog is what no sprint holds and nobody started: those two would say nothing. */
export const facetsOf = (q: Query) => FACET_KEYS.filter((f) => q.base !== 'backlog' || (f !== 'sprint' && f !== 'status'))

export const activeFacets = (filters: Filters) => FACET_KEYS.filter((f) => filters[f]?.length)

/** A query as text, the same for the same list whatever the order its filters were ticked in. */
export const queryKey = (q: Query) => JSON.stringify([q.base, q.jiraFilter, q.text.trim(), activeFacets(q.filters).map((f) => [f, [...q.filters[f]!].sort()])])

/** What the page at `search` lists: the view, with the changes the path holds. */
export function readQuery(view: View, search: string): Query {
  const s = new URLSearchParams(search)
  const filters: Filters = {}
  for (const entry of s.getAll('filter')) {
    const at = entry.indexOf(':')
    const facet = entry.slice(0, at) as Facet
    if (FACET_KEYS.includes(facet)) filters[facet] = [...(filters[facet] ?? []), entry.slice(at + 1)]
  }
  return { base: view.base, jiraFilter: view.jiraFilter, text: s.get('q') ?? view.text, filters: s.has('filter') ? filters : view.filters }
}

// Lighter than URLSearchParams' encoding, so the path stays readable.
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/gi, ':')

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

/** Whether a filter or a word narrows the list, the spaces aside: they say where to look. */
export const narrowed = (q: Query) => !!q.text.trim() || activeFacets(q.filters).some((f) => f !== 'space')

const WORDS: Record<string, string> = { 'assignee:me': 'Me', 'assignee:none': 'No one', 'reporter:me': 'Me', 'sprint:active': 'Active sprints', 'sprint:none': 'No sprint' }
/** Values that say what they are; the others (a person, a sprint, an epic) are ids, named by Jira's choices. */
export const isNamed = (facet: Facet, value: string) => ['space', 'status', 'type', 'label'].includes(facet) || `${facet}:${value}` in WORDS
export function valueName(facet: Facet, value: string, choices: Choice[] | undefined): string {
  if (isNamed(facet, value)) return WORDS[`${facet}:${value}`] ?? value
  if (!choices) return '…'
  return choices.find((c) => c.value === value)?.label ?? (facet === 'sprint' ? 'Ended' : value)
}

/** A ticket's key typed or pasted in the search. */
export const ticketKey = (text: string) => /^[a-z][a-z0-9_]*-\d+$/i.exec(text.trim())?.[0].toUpperCase()

/** List or columns: what is grouped by status. The backlog is ranked and All tickets is a search: they stay lists. */
export const hasColumns = (view: View) => view.base !== 'backlog' && view.id !== 'all'
export const isDefault = (view: View) => ['sprint', 'backlog', 'all'].includes(view.id)

// Work under way first: that is what a sprint is opened for.
const TONE_ORDER: Tone[] = ['doing', 'todo', 'done']
const COLUMN_ORDER: Tone[] = ['todo', 'doing', 'done']

export interface StatusGroup {
  status: Status
  tickets: Ticket[]
}

/** The tickets by status. `board`: the statuses in their board's order, when there is one. */
function byStatus(tickets: Ticket[], tones: Tone[], board: string[] = []): StatusGroup[] {
  const groups = new Map<string, StatusGroup>()
  // By name: each space of a company may have its own "In progress".
  for (const ticket of tickets) {
    const group = groups.get(ticket.status.name) ?? { status: ticket.status, tickets: [] }
    group.tickets.push(ticket)
    groups.set(ticket.status.name, group)
  }
  const place = (s: Status) => (board.includes(s.id) ? board.indexOf(s.id) : board.length)
  return [...groups.values()].sort(
    (a, b) => tones.indexOf(a.status.tone) - tones.indexOf(b.status.tone) || place(a.status) - place(b.status) || a.status.name.localeCompare(b.status.name)
  )
}

export const listGroups = (tickets: Ticket[], board?: string[]) => byStatus(tickets, TONE_ORDER, board)
/** A view without a board: one column per status it holds. */
export const statusColumns = (tickets: Ticket[]) =>
  byStatus(tickets, COLUMN_ORDER).map((g) => ({ name: g.status.name, statusIds: [...new Set(g.tickets.map((t) => t.status.id))], done: g.status.tone === 'done' }))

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
  if (s.state === 'future') return s.start && `starts ${format(s.start, 'MMM d')}`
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
