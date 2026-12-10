import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { Button, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, Skeleton, toast } from '@renshi/ui'
import { db, server, setCount, setTitle, useData, useEmbedded, useQuery, useRefresh, useStored } from '@renshi/app'
import { CheckIcon, SearchIcon } from 'lucide-react'
import { Backlog } from './backlog'
import { Board } from './board'
import { jira } from './data'
import { FilterBar, SprintBar } from './filter-bar'
import { AllTickets, LoadMore, StatusList } from './list'
import { hasColumns, isDefault, narrowed, queryKey, querySearch, readQuery, ticketKey } from './listing'
import { MoveProvider } from './moves'
import { asJiraError, attempt, Trouble } from './parts'
import { useTicketSessions } from './sessions'
import { AppContext, useApp, useList, useOpenTicket, type AppShared } from './shared'
import { viewPath, ViewTabs } from './tabs'
import type { BacklogGroup, Facet, Page, Query, SprintLoad, Ticket, View } from './types'

const save = (change: Promise<unknown>) => void change.catch((e: unknown) => toast.error(asJiraError(e).message))

/** What the lists and the ticket pages share while the app runs: they are routes under this one. */
export function JiraShell() {
  // In Notifications a ticket shows alone: no tab to count.
  const embedded = useEmbedded()
  // Who the user is and the site: kept an hour for every page of the installation.
  const me = useQuery(() => jira.me(), [], { key: 'me', fresh: 60 * 60_000 })
  const { spaces, noSpaces } = useSpaces()
  const sessions = useTicketSessions()
  const tabs = useViews()
  const { patch, patched } = usePatches()
  const [focus, setFocus] = useState<string>()
  const { counts, counted } = useCounts(embedded ? undefined : tabs.views, spaces)

  const shared: AppShared = { me: me.data, spaces, noSpaces, patch, patched, sessions, ...tabs, counts, counted, focus, setFocus }
  return (
    <AppContext.Provider value={shared}>
      <MoveProvider>
        <Outlet />
      </MoveProvider>
    </AppContext.Provider>
  )
}

/** The spaces picked on the settings page; until then, those with the user's recent work, kept for when Jira cannot say. */
function useSpaces(): Pick<AppShared, 'spaces' | 'noSpaces'> {
  const [picked, , read] = useStored<string[]>('spaces', [])
  const [last, setLast, readLast] = useStored<string[] | null>('last-spaces', null)
  const unset = read && !picked.length
  const recent = useQuery(async () => (unset ? attempt(() => jira.recentSpaces()) : null), [unset], { key: 'recent-spaces' })
  const found = recent.data?.value
  useEffect(() => {
    if (found && JSON.stringify(found) !== JSON.stringify(last)) setLast(found)
    // Kept when Jira answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])
  if (!unset) return { spaces: read ? picked : undefined }
  const spaces = found ?? (readLast ? (last ?? undefined) : undefined)
  return { spaces, noSpaces: !spaces && recent.data?.error ? { error: recent.data.error, retry: recent.reload } : undefined }
}

function useViews(): Pick<AppShared, 'views' | 'saveView' | 'removeView' | 'orderViews'> {
  const stored = useData(() => server.views() as Promise<View[]>)
  // A change shows before the database has it.
  const sorted = (all?: View[]) => all && [...all].sort((a, b) => a.position - b.position)
  const [views, setViews] = useState(() => sorted(stored.data))
  const [read, setRead] = useState(stored.data)
  if (stored.data !== read) {
    setRead(stored.data)
    if (stored.data) setViews(sorted(stored.data))
  }
  return {
    views,
    saveView: (view) => {
      setViews((all = []) => (all.some((v) => v.id === view.id) ? all.map((v) => (v.id === view.id ? view : v)) : [...all, view]))
      save(server.saveView(view))
    },
    removeView: (view) => {
      setViews((all = []) => all.filter((v) => v.id !== view.id))
      save(server.removeView(view.id))
      // With the list it showed last (useList).
      save(db.run('DELETE FROM vqa_kv WHERE key = ?', [`last:${view.id}`]))
    },
    orderViews: (ids) => {
      setViews((all = []) => ids.flatMap((id) => all.find((v) => v.id === id) ?? []))
      save(server.orderViews(ids))
    }
  }
}

/** Local edits: each holds until Jira gives a version of the ticket later than the one it was made on. */
function usePatches(): Pick<AppShared, 'patch' | 'patched'> {
  const [patches, setPatches] = useState<Record<string, { on?: string; value: Partial<Ticket> }>>({})
  // Jira's search lags behind its edits, so a list loaded right after one may still have the old version.
  const seen = useRef(new Map<string, string>())
  return {
    patch: (id, value) =>
      setPatches((all) => {
        const on = seen.current.get(id)
        return { ...all, [id]: { on, value: { ...(all[id]?.on === on && all[id]?.value), ...value } } }
      }),
    patched: (ticket) => {
      const patch = patches[ticket.id]
      const last = seen.current.get(ticket.id)
      if (!last || new Date(ticket.updated) > new Date(last)) seen.current.set(ticket.id, ticket.updated)
      const later = patch?.on && new Date(ticket.updated) > new Date(patch.on)
      return patch && !later ? { ...ticket, ...patch.value } : ticket
    }
  }
}

/** How many tickets each of the user's own views holds, and All tickets. */
function useCounts(views: View[] | undefined, spaces: string[] | undefined): Pick<AppShared, 'counts' | 'counted'> {
  const refresh = useRefresh()
  const [counts, setCounts] = useState<AppShared['counts']>({})
  const counted = (view: string, count: number) => setCounts((all) => (all[view] === count ? all : { ...all, [view]: count }))
  const own = (views ?? []).filter((v) => !isDefault(v) || v.id === 'all')
  const key = JSON.stringify([own.map((v) => [v.id, queryKey(v)]), spaces, refresh])
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!spaces) return
    for (const view of own) {
      const question = JSON.stringify([view.id, queryKey(view), spaces, refresh])
      if (asked.current.has(question)) continue
      asked.current.add(question)
      // A count is a detail: without it the tab only has its name.
      jira.count(view, spaces).then((n) => n !== undefined && counted(view.id, n), () => {})
    }
    // The key says it all.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { counts, counted }
}

// ---- /views/:id ----

/** Below it the tabs become a menu and the board one column (a session's workspace). */
const NARROW = 640
/** What a view grouped by status loads before "Load 50 more": groups need most of their tickets. */
const FULL = 200

/** What a tab loaded, by what it lists, and the query it answers: while another one loads, this list stays. */
interface Loaded {
  query: Query
  sprint?: SprintLoad
  backlog?: BacklogGroup[]
  page?: Page
}

async function load(view: View, query: Query, spaces: string[]): Promise<Loaded> {
  if (query.base === 'sprint') return { query, sprint: await jira.sprint(query, spaces) }
  if (query.base === 'backlog') return { query, backlog: await jira.backlog(query, spaces) }
  const page = await jira.search(query, spaces)
  while (hasColumns(view) && page.next && page.tickets.length < FULL) {
    const more = await jira.search(query, spaces, page.next)
    page.tickets.push(...more.tickets)
    page.next = more.next
  }
  return { query, page }
}

/** `/views/:id`: the tabs, the search and filters, then the view's tickets. */
export function ViewPage() {
  const { id } = useParams()
  const { views, spaces, noSpaces } = useApp()
  const navigate = useNavigate()
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!root) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW))
    observer.observe(root)
    return () => observer.disconnect()
  }, [root])

  const view = views?.find((v) => v.id === id)
  if (views && !view) return <Navigate to="/views/sprint" replace />
  return (
    <div ref={setRoot} className="flex min-h-0 flex-1 flex-col">
      {noSpaces && <Trouble error={noSpaces.error} onRetry={noSpaces.retry} className="m-3 w-auto" />}
      {view && !!spaces?.length && <ViewContent view={view} spaces={spaces} narrow={narrow} />}
      {spaces?.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No space picked</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={() => void navigate('/settings')}>
              Choose spaces
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}

function ViewContent({ view, spaces, narrow }: { view: View; spaces: string[]; narrow: boolean }) {
  const { views = [], saveView, patched, counts, counted } = useApp()
  const { search } = useLocation()
  const navigate = useNavigate()
  const [facet, setFacet] = useState<Facet | null>(null)
  // A new view is named, then its first filter picked.
  const [naming, setNaming] = useState<{ id: string; empty?: boolean }>()

  const query = readQuery(view, search)
  const changed = querySearch(view, query) !== ''
  /** Refines this page: the same entry in the history, a new query. */
  const setQuery = (next: Partial<Query>) => void navigate({ search: querySearch(view, { ...query, ...next }) }, { replace: true })
  const list = useList<Loaded>(view.id, JSON.stringify([view.id, queryKey(query), spaces]), !changed, () => load(view, query, spaces))
  const { query: shown = query, sprint, backlog, page } = list.value ?? {}
  // A ticket moved out of the sprint from its menu leaves the sprint's lists.
  const tickets = (sprint ?? page)?.tickets.flatMap((t) => {
    const now = patched(t)
    return sprint && inShown(sprint, t) && !inShown(sprint, now) ? [] : [now]
  })
  const open = useOpenTicket(view.name, [])

  const { jiraFilter } = view
  const jiraFilters = useQuery(async () => (jiraFilter ? jira.jiraFilters() : []), [jiraFilter], { key: 'jira-filters', fresh: 5 * 60_000 })

  const own = !isDefault(view)
  useEffect(() => void setTitle(view.name), [view.name])
  // The tab counts what it keeps, whatever is filtered now.
  const held = sprint ? sprint.tickets.length : page && !page.next ? page.tickets.length : undefined
  useEffect(() => {
    if (own && !changed && !list.waiting && held !== undefined) counted(view.id, held)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own, changed, list.waiting, held, view.id])
  useEffect(() => {
    setCount(own ? counts[view.id] : undefined)
  }, [own, counts, view.id])

  const create = (made: Partial<View>) => {
    const next: View = { base: 'all', text: '', filters: {}, layout: 'list', notify: false, name: 'New view', ...made, id: crypto.randomUUID().slice(0, 8), position: views.length }
    saveView(next)
    setNaming({ id: next.id, empty: !made.base })
    void navigate(viewPath(next), { replace: true })
  }
  const clear = () => setQuery({ text: '', filters: { space: query.filters.space } })

  const more = page?.next && (
    <LoadMore
      load={async () => {
        const next = await jira.search(query, spaces, page.next)
        list.extend({ query, page: { tickets: [...page.tickets, ...next.tickets], next: next.next } })
      }}
    />
  )
  const foot = more && (
    <>
      Showing {page.tickets.length}
      {more}
    </>
  )
  const columns = hasColumns(view) && view.layout === 'columns'

  const content = () => {
    if (backlog)
      return backlog.some((g) => g.tickets.length) ? (
        <Backlog name={view.name} query={shown} groups={backlog.map((g) => ({ ...g, tickets: g.tickets.map(patched) }))} onChange={(groups) => list.extend({ query, backlog: groups })} narrow={narrow} />
      ) : (
        <Nothing view={view} query={shown} onClear={clear} />
      )
    if (!tickets) return <Loading />
    if (!tickets.length) return <Nothing view={view} query={shown} onClear={clear} />
    if (columns) return <Board view={view.id} name={view.name} tickets={tickets} columns={sprint?.columns} narrow={narrow} />
    if (view.id === 'all') return <AllTickets name={view.name} query={shown} page={{ ...page, tickets }} total={changed ? undefined : counts.all} foot={foot} narrow={narrow} />
    return <StatusList name={view.name} tickets={tickets} board={sprint?.columns} foot={foot} narrow={narrow} />
  }

  return (
    <>
      <ViewTabs
        view={view}
        narrow={narrow}
        kanban={!!sprint?.kanban}
        naming={naming?.id}
        setNaming={(id) => {
          if (!id && naming?.empty) setFacet('status')
          setNaming(id ? { id } : undefined)
        }}
        onNew={create}
      />
      <FilterBar
        query={query}
        changed={changed}
        narrow={narrow}
        waiting={list.waiting}
        jiraFilter={jiraFilter && (jiraFilters.data?.find((f) => f.id === jiraFilter)?.name ?? 'Jira filter')}
        facet={facet}
        setFacet={setFacet}
        onText={(text) => setQuery({ text })}
        onFilters={(filters) => setQuery({ filters })}
        onEnter={(text) => {
          const key = ticketKey(text)
          if (key) open(key)
          else if (tickets?.length === 1 && !list.waiting && text.trim() === query.text) open(tickets[0].key)
        }}
        onSave={() => {
          saveView({ ...view, text: query.text, filters: query.filters })
          void navigate({ search: '' }, { replace: true })
          toast.success(`${view.name} saved`)
        }}
        onSaveAs={(name) => create({ name, base: query.base, jiraFilter: query.jiraFilter, text: query.text, filters: query.filters, layout: view.layout })}
      />
      {sprint && <SprintBar load={withMoves(sprint, patched)} filters={query.filters} narrow={narrow} />}
      {list.error && <Trouble error={list.error} onRetry={list.retry} stale={list.value && list.at} className="m-3 w-auto" />}
      {!(list.error && !list.value) && (
        <div key={view.id} className={columns ? 'flex min-h-0 flex-1 flex-col' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          {content()}
        </div>
      )}
    </>
  )
}

const inShown = (load: SprintLoad, ticket: Ticket) => ticket.sprintIds.some((id) => load.sprints.some((s) => s.id === id))

/** The sprints' progress with the tickets moved since they loaded. */
function withMoves(load: SprintLoad, patched: (t: Ticket) => Ticket): SprintLoad {
  const progress = structuredClone(load.progress)
  for (const ticket of load.tickets) {
    const { tone } = patched(ticket).status
    if (tone === ticket.status.tone) continue
    for (const counts of ticket.sprintIds.flatMap((id) => progress[id] ?? [])) {
      counts[ticket.status.tone]--
      counts[tone]++
    }
  }
  return { ...load, progress }
}

function Nothing({ view, query, onClear }: { view: View; query: Query; onClear: () => void }) {
  const text = query.text.trim()
  const match = narrowed(query) && (!isDefault(view) ? text !== '' : true)
  const said: Record<string, string> = {
    sprint: 'No ticket in this sprint matches',
    backlog: 'No ticket in the backlog matches',
    all: text ? `No ticket matches “${text}”` : 'No ticket matches'
  }
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{match ? <SearchIcon /> : <CheckIcon />}</EmptyMedia>
        <EmptyTitle>{match ? (said[view.id] ?? `Nothing in ${view.name} matches`) : `Nothing in ${view.name}`}</EmptyTitle>
      </EmptyHeader>
      {match && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onClear}>
            Clear
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

const Loading = () => (
  <div className="flex flex-col gap-4 px-3 py-4">
    {['w-3/5', 'w-2/5', 'w-1/2', 'w-3/4', 'w-2/5', 'w-3/5'].map((width, i) => (
      <div key={i} className="flex items-center gap-3">
        <Skeleton className="size-4" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className={`h-3 ${width}`} />
      </div>
    ))}
  </div>
)
