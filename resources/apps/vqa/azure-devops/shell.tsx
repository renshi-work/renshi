import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Skeleton, toast } from '@renshi/ui'
import { db, server, setCount, setTitle, useData, useEmbedded, useQuery, useRefresh, useStored } from '@renshi/app'
import { CheckIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { Backlog } from './backlog'
import { Board } from './board'
import { ado } from './data'
import { FilterBar, SprintBar } from './filter-bar'
import { AllItems, GroupedList, LoadMore } from './list'
import { findView, freeName, hasColumns, narrowed, queryKey, querySearch, readQuery, sectionsOf, viewPath } from './listing'
import { NewItemDialog } from './new-item'
import { asAdoError, attempt, Trouble } from './parts'
import { useItemSessions } from './sessions'
import { AppContext, useApp, useList, useOpenItem, type AppShared } from './shared'
import { NewViewMenu, sourceOf, ViewTabs } from './tabs'
import type { BacklogGroup, Facet, Page, Query, Scope, SprintLoad, View, WorkItem } from './types'
import { itemId } from './wiql'

const save = (change: Promise<unknown>) => void change.catch((e: unknown) => toast.error(asAdoError(e).message))

/** What the lists and the work item pages share while the app runs: they are routes under this one. */
export function AdoShell() {
  // In Notifications a work item shows alone: no tab to count.
  const embedded = useEmbedded()
  // Who the user is and the organization: kept an hour for every page of the installation.
  const me = useQuery(() => ado.me(), [], { key: 'me', fresh: 60 * 60_000 })
  const { scope, noScope } = useScope()
  const sessions = useItemSessions()
  const tabs = useViews()
  const { patch, patched } = usePatches()
  const [focus, setFocus] = useState<number>()
  const { counts, counted } = useCounts(embedded ? undefined : tabs.views, scope)

  const shared: AppShared = { me: me.data, scope, noScope, patch, patched, sessions, ...tabs, counts, counted, focus, setFocus }
  return (
    <AppContext.Provider value={shared}>
      <Outlet />
    </AppContext.Provider>
  )
}

/** The projects picked on the settings page; until then, those with the user's recent work and their default team. */
function useScope(): Pick<AppShared, 'scope' | 'noScope'> {
  const [picked, , read] = useStored<Scope[]>('scope', [])
  const [last, setLast, readLast] = useStored<Scope[] | null>('last-scope', null)
  const unset = read && !picked.length
  const recent = useQuery(
    async () => (unset ? attempt(async () => Promise.all((await ado.recentProjects()).slice(0, 5).map(async (project) => ({ project, team: await ado.defaultTeam(project) })))) : null),
    [unset],
    { key: 'recent-scope' }
  )
  const found = recent.data?.value
  useEffect(() => {
    if (found && JSON.stringify(found) !== JSON.stringify(last)) setLast(found)
    // Kept when Azure DevOps answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])
  if (!unset) return { scope: read ? picked : undefined }
  const scope = found ?? (readLast ? (last ?? undefined) : undefined)
  return { scope, noScope: !scope && recent.data?.error ? { error: recent.data.error, retry: recent.reload } : undefined }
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

/** Local edits: each holds until Azure DevOps gives a revision of the work item later than the one it was made on. */
function usePatches(): Pick<AppShared, 'patch' | 'patched'> {
  const [patches, setPatches] = useState<Record<number, { on?: number; value: Partial<WorkItem> }>>({})
  // A list loaded right after an edit may still have the old revision.
  const seen = useRef(new Map<number, number>())
  return {
    patch: (id, value) =>
      setPatches((all) => {
        const on = seen.current.get(id)
        return { ...all, [id]: { on, value: { ...(all[id]?.on === on && all[id]?.value), ...value } } }
      }),
    patched: (item) => {
      const patch = patches[item.id]
      const last = seen.current.get(item.id)
      if (last === undefined || item.rev > last) seen.current.set(item.id, item.rev)
      const later = patch?.on !== undefined && item.rev > patch.on
      return patch && !later ? { ...item, ...patch.value } : item
    }
  }
}

/** How many work items each view holds. */
function useCounts(views: View[] | undefined, scope: Scope[] | undefined): Pick<AppShared, 'counts' | 'counted'> {
  const refresh = useRefresh()
  const [counts, setCounts] = useState<AppShared['counts']>({})
  const counted = (view: string, count: number) => setCounts((all) => (all[view] === count ? all : { ...all, [view]: count }))
  const own = views ?? []
  const key = JSON.stringify([own.map((v) => [v.id, queryKey(v)]), scope, refresh])
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!scope) return
    for (const view of own) {
      const question = JSON.stringify([view.id, queryKey(view), scope, refresh])
      if (asked.current.has(question)) continue
      asked.current.add(question)
      // A count is a detail: without it the tab only has its name.
      ado.count(view, scope).then(
        (n) => n !== undefined && counted(view.id, n),
        () => {}
      )
    }
    // The key says it all.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { counts, counted }
}

// ---- /views/:id ----

/** Below it the tabs become a menu and the board one column (a session's workspace). */
const NARROW = 640
/** What a view in groups, columns or a hierarchy loads before "Load more": each needs most of its work items. */
const FULL = 200

/** What a tab loaded, by what it lists, and the query it answers: while another one loads, this list stays. */
interface Loaded {
  query: Query
  sprint?: SprintLoad
  backlog?: BacklogGroup[]
  page?: Page
}

async function load(view: View, query: Query, scope: Scope[]): Promise<Loaded> {
  if (query.base === 'sprint') return { query, sprint: await ado.sprint(query, scope) }
  if (query.base === 'backlog') return { query, backlog: await ado.backlog(query, scope) }
  const page = await ado.search(query, scope)
  while ((hasColumns(view) || sectionsOf(view.group) !== 'none' || view.hierarchy) && page.next && page.items.length < FULL) {
    const more = await ado.search(query, scope, page.next)
    page.items.push(...more.items)
    page.next = more.next
  }
  return { query, page }
}

/** What a new view's page does first: its name typed in its tab, then (`edit`) its filters picked. */
interface Created {
  created?: { edit: boolean; empty: boolean }
}

/** Makes a view, its name free (`freeName`), and opens it. */
function useNewView() {
  const { views = [], saveView } = useApp()
  const navigate = useNavigate()
  return (made: Partial<View>, edit = true) => {
    const next: View = { base: 'all', text: '', filters: {}, layout: 'list', group: 'state', hierarchy: false, hidden: [], notify: false, ...made, name: freeName(views, made.name ?? 'New view'), id: crypto.randomUUID().slice(0, 8), position: views.length }
    saveView(next)
    const empty = next.base === 'all' && !Object.values(next.filters).some((v) => v?.length)
    void navigate(viewPath(next), { replace: true, state: { created: { edit, empty } } satisfies Created })
  }
}

/** `/`: the first view, or (the user deleted every one) a way to make one. */
export function FirstView() {
  const { views } = useApp()
  const create = useNewView()
  if (!views) return null
  if (views.length) return <Navigate to={viewPath(views[0])} replace />
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No views</EmptyTitle>
        <EmptyDescription>A view lists the work items you choose: yours, a sprint, the backlog, or any filter.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <NewViewMenu onNew={create}>
          <Button size="sm" variant="outline" className="text-sm">
            <PlusIcon data-icon="inline-start" />
            New view
          </Button>
        </NewViewMenu>
      </EmptyContent>
    </Empty>
  )
}

/** `/views/:slug`: the tabs, the search and filters, then the view's work items. */
export function ViewPage() {
  const { slug = '' } = useParams()
  const { views, scope, noScope } = useApp()
  const navigate = useNavigate()
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!root) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW))
    observer.observe(root)
    return () => observer.disconnect()
  }, [root])

  // Renamed, the view shows until the path follows its name.
  const { search } = useLocation()
  const [last, setLast] = useState<string>()
  const found = views && findView(views, slug)
  if (found && found.id !== last) setLast(found.id)
  const view = found ?? views?.find((v) => v.id === last)
  useEffect(() => {
    if (view && !found) void navigate(viewPath(view) + search, { replace: true })
  }, [view, found, navigate, search])
  if (views && !view) return <Navigate to="/" replace />
  return (
    <div ref={setRoot} className="flex min-h-0 flex-1 flex-col">
      {noScope && <Trouble error={noScope.error} onRetry={noScope.retry} className="m-3 w-auto" />}
      {view && !!scope?.length && <ViewContent view={view} scope={scope} narrow={narrow} />}
      {scope?.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No project picked</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" className="text-sm" onClick={() => void navigate('/settings')}>
              Choose projects
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}

function ViewContent({ view, scope, narrow }: { view: View; scope: Scope[]; narrow: boolean }) {
  const { saveView, patched, counts, counted } = useApp()
  const location = useLocation()
  const { search } = location
  const navigate = useNavigate()
  const newView = useNewView()
  const [facet, setFacet] = useState<Facet | null>(null)
  const [creating, setCreating] = useState(false)
  // A new view is named, then its first filter picked.
  const [naming, setNaming] = useState<{ id: string; empty?: boolean }>()
  // The view whose own filters show, to change them; out of it they are the view's, unseen (only what changed since shows).
  const [editing, setEditing] = useState<string>()
  const [shownId, setShownId] = useState(view.id)
  if (shownId !== view.id) {
    setShownId(view.id)
    if (editing !== view.id) setEditing(undefined)
  }
  const isEditing = editing === view.id
  // A view just made: its name, then its filters.
  const created = (location.state as Created | null)?.created
  useEffect(() => {
    if (!created) return
    setNaming({ id: view.id, empty: created.empty })
    if (created.edit) setEditing(view.id)
    void navigate({ search }, { replace: true, state: null })
    // Once per view made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [created])

  const query = readQuery(view, search)
  const changed = querySearch(view, query) !== ''
  // A search finds something in the tab and leaves it as it was: only other filters are the tab's to save.
  const edited = querySearch(view, { ...query, text: view.text }) !== ''
  /** Refines this page: the same entry in the history, a new query. */
  const setQuery = (next: Partial<Query>) => void navigate({ search: querySearch(view, { ...query, ...next }) }, { replace: true })
  const list = useList<Loaded>(view.id, JSON.stringify([view.id, queryKey(query), scope]), !changed, () => load(view, query, scope))
  const { query: shown = query, sprint, backlog, page } = list.value ?? {}
  // A work item moved out of the sprint from its menu leaves the sprint's lists.
  const items = (sprint ?? page)?.items.flatMap((i) => {
    const now = patched(i)
    return sprint && !sprint.sprints.some((s) => s.path === now.iteration) ? [] : [now]
  })
  const open = useOpenItem(view.name, [])

  const { adoQuery } = view
  const queries = useQuery(async () => (adoQuery ? (await ado.savedQueries(scope, { all: true })).items : []), [adoQuery?.id, JSON.stringify(scope)], { key: 'saved-queries', fresh: 5 * 60_000 })

  useEffect(() => void setTitle(view.name), [view.name])
  // The tab counts what it keeps, whatever is filtered now.
  const held = sprint ? sprint.items.length : page && !page.next ? page.items.length : undefined
  useEffect(() => {
    if (!changed && !list.waiting && held !== undefined) counted(view.id, held)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed, list.waiting, held, view.id])
  // What waits for the user: the view's work items.
  useEffect(() => {
    setCount(counts[view.id])
  }, [counts, view.id])

  // Out of editing, clearing goes back to the view's own filters; editing, it leaves none but the projects.
  const clear = () => (isEditing ? setQuery({ text: '', filters: { project: query.filters.project } }) : void navigate({ search: '' }, { replace: true }))
  /** Its own filters, on screen to change; what changed on it since stays, the search goes (it is never saved). */
  const edit = (v: View) => {
    setFacet(null)
    setEditing(v.id)
    if (v.id !== view.id) void navigate(viewPath(v), { replace: true })
    else setQuery({ text: view.text })
  }
  const doneEditing = (keep: boolean) => {
    setFacet(null)
    setEditing(undefined)
    if (keep && changed) {
      saveView({ ...view, filters: query.filters })
      toast.success(`${view.name} saved`)
    }
    void navigate({ search: '' }, { replace: true })
  }

  const more = page?.next && (
    <LoadMore
      load={async () => {
        const next = await ado.search(query, scope, page.next)
        list.extend({ query, page: { items: [...page.items, ...next.items], next: next.next } })
      }}
    />
  )
  const foot = more && (
    <>
      Showing {page.items.length}
      {more}
    </>
  )
  const columns = hasColumns(view) && view.layout === 'columns'

  const content = () => {
    if (backlog)
      return backlog.some((g) => g.items.length) ? (
        <Backlog name={view.name} query={shown} groups={backlog.map((g) => ({ ...g, items: g.items.map(patched) }))} onChange={(groups) => list.extend({ query, backlog: groups })} hidden={view.hidden} narrow={narrow} />
      ) : (
        <Nothing view={view} query={shown} editing={isEditing} onClear={clear} />
      )
    if (!items) return <Loading />
    if (sprint && !sprint.sprints.length) return <NoSprint />
    if (!items.length) return <Nothing view={view} query={shown} editing={isEditing} onClear={clear} />
    if (columns) return <Board view={view.id} name={view.name} items={items} group={view.group} narrow={narrow} />
    if (view.base === 'all' && sectionsOf(view.group) === 'none' && !view.hierarchy) return <AllItems name={view.name} query={shown} page={{ ...page, items }} total={changed ? undefined : counts[view.id]} foot={foot} hidden={view.hidden} narrow={narrow} />
    return <GroupedList view={view.id} name={view.name} items={items} group={sectionsOf(view.group)} hierarchy={view.hierarchy} foot={foot} hidden={view.hidden} narrow={narrow} />
  }

  return (
    <>
      <ViewTabs
        view={view}
        narrow={narrow}
        naming={naming?.id}
        setNaming={(id) => {
          if (!id && naming?.empty) setFacet('state')
          setNaming(id ? { id } : undefined)
        }}
        onNew={newView}
        editing={isEditing}
        onEdit={edit}
        onCancelEdit={() => doneEditing(false)}
        extra={
          <Button size="sm" variant="ghost" aria-label={narrow ? 'New work item' : undefined} className="text-sm" onClick={() => setCreating(true)}>
            <PlusIcon data-icon={narrow ? undefined : 'inline-start'} />
            {!narrow && 'New work item'}
          </Button>
        }
      />
      <FilterBar
        view={view}
        query={query}
        changed={edited}
        editing={isEditing}
        narrow={narrow}
        waiting={list.waiting}
        source={sourceOf(view, adoQuery && queries.data?.find((q) => q.id === adoQuery.id)?.name)}
        facet={facet}
        setFacet={setFacet}
        onText={(text) => setQuery({ text })}
        onFilters={(filters) => setQuery({ filters })}
        onEnter={(text) => {
          const id = itemId(text)
          if (id) open(id)
          else if (items?.length === 1 && !list.waiting && text.trim() === query.text) open(items[0].id)
        }}
        onSave={() => {
          const saved = { ...view, filters: query.filters }
          saveView(saved)
          void navigate({ search: querySearch(saved, query) }, { replace: true })
          toast.success(`${view.name} saved`)
        }}
        onSaveAs={(name) => newView({ name, base: query.base, adoQuery: query.adoQuery, text: view.text, filters: query.filters, layout: view.layout, group: view.group, hierarchy: view.hierarchy, hidden: view.hidden }, false)}
        onDone={doneEditing}
      />
      {sprint && <SprintBar load={withMoves(sprint, patched)} narrow={narrow} />}
      {list.error && <Trouble error={list.error} onRetry={list.retry} stale={list.value && list.at} className="m-3 w-auto" />}
      {!(list.error && !list.value) && (
        <div key={view.id} className={columns ? 'flex min-h-0 flex-1 flex-col' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          {content()}
        </div>
      )}
      <NewItemDialog open={creating} onOpenChange={setCreating} project={query.filters.project?.[0]} onCreated={list.retry} />
    </>
  )
}

/** The sprints' progress with the work items moved since they loaded. */
function withMoves(load: SprintLoad, patched: (i: WorkItem) => WorkItem): SprintLoad {
  const progress = structuredClone(load.progress)
  const tone = (i: WorkItem) => (i.state.category === 'Proposed' ? 'todo' : i.state.category === 'Completed' || i.state.category === 'Removed' ? 'done' : 'doing')
  for (const item of load.items) {
    const now = tone(patched(item))
    const was = tone(item)
    const counts = progress[item.iteration]
    if (now === was || !counts) continue
    counts[was]--
    counts[now]++
  }
  return { ...load, progress }
}

/** An empty list: Clear filters when what was added to the view (or, editing, any filter) left nothing. */
function Nothing({ view, query, editing, onClear }: { view: View; query: Query; editing: boolean; onClear: () => void }) {
  const text = query.text.trim()
  const match = editing ? narrowed(query) : querySearch(view, query) !== ''
  const said: Partial<Record<View['base'], string>> = {
    mine: 'Nothing assigned to you matches',
    sprint: 'Nothing in this sprint matches',
    backlog: 'Nothing in the backlog matches',
    all: text ? `No work item matches “${text}”` : 'No work item matches'
  }
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{match ? <SearchIcon /> : <CheckIcon />}</EmptyMedia>
        <EmptyTitle>{match ? (said[view.base] ?? `Nothing in ${view.name} matches`) : `Nothing in ${view.name}`}</EmptyTitle>
      </EmptyHeader>
      {match && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={onClear} className="text-sm">
            Clear filters
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

const NoSprint = () => (
  <Empty>
    <EmptyHeader>
      <EmptyTitle>No current sprint</EmptyTitle>
    </EmptyHeader>
  </Empty>
)

const Loading = () => (
  <div className="flex flex-col gap-4 px-3 py-4">
    {['w-3/5', 'w-2/5', 'w-1/2', 'w-3/4', 'w-2/5', 'w-3/5'].map((width, i) => (
      <div key={i} className="flex items-center gap-3">
        <Skeleton className="size-4" />
        <Skeleton className="h-3 w-12" />
        <Skeleton className={`h-3 ${width}`} />
      </div>
    ))}
  </div>
)
