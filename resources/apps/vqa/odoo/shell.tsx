import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { Button, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, Skeleton, toast } from '@renshi/ui'
import { db, server, setCount, setTitle, useData, useEmbedded, useRefresh, useStored } from '@renshi/app'
import { CheckIcon, SearchIcon } from 'lucide-react'
import { Board } from './board'
import { odoo } from './data'
import { FilterBar } from './filter-bar'
import { DeadlineList, GroupedList, HeadFact, LoadMore } from './list'
import { hasColumns, isDefault, mergeStages, narrowed, queryKey, querySearch, readQuery, taskNumber } from './listing'
import { LogTimeHost, useOdooBasics } from './menu'
import { NewTaskDialog } from './new-task'
import { asOdooError, Trouble, useTaskSessions } from './parts'
import { AppContext, useList, useOdoo, useOpenTask, type OdooShared } from './shared'
import { viewPath, ViewTabs } from './tabs'
import type { ColumnsLoad, DeadlineGroup, Facet, Group, Page, Query, Task, View } from './types'

const save = (change: Promise<unknown>) => void change.catch((e: unknown) => toast.error(asOdooError(e).message))

/** What the lists and the task pages share while the app runs: they are routes under this one. It draws nothing itself. */
export function OdooShell() {
  // In Notifications a task shows alone: no tab to count.
  const embedded = useEmbedded()
  const { me, priorities, projects } = useOdooBasics()
  // The projects picked on the settings page; none = every project.
  const [picked, , read] = useStored<number[]>('projects', [])
  const scope = read ? picked : undefined
  const sessions = useTaskSessions()
  const tabs = useViews()
  const { patch, patched } = usePatches()
  const [focus, setFocus] = useState<number>()
  const { counts, counted } = useCounts(embedded ? undefined : tabs.views, scope)
  useBoardProject(tabs.views, scope, tabs.saveView)

  const shared: OdooShared = { me, scope, projects, priorities, patch, patched, sessions, ...tabs, counts, counted, focus, setFocus }
  return (
    <AppContext.Provider value={shared}>
      <Outlet />
      <LogTimeHost />
    </AppContext.Provider>
  )
}

function useViews(): Pick<OdooShared, 'views' | 'saveView' | 'removeView' | 'orderViews'> {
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

/** The Board opens the first time on the user's first starred project (in scope): an ordinary Project filter, saved on it. */
function useBoardProject(views: View[] | undefined, scope: number[] | undefined, saveView: (view: View) => void) {
  const [done, setDone, read] = useStored<boolean>('board-project', false)
  // Once while the page is open: a failure asks again the next time it opens, not at once (and again and again).
  const asked = useRef(false)
  const board = views?.find((v) => v.id === 'board')
  useEffect(() => {
    if (!read || done || !board || !scope || asked.current) return
    asked.current = true
    setDone(true)
    if (board.filters.project?.length) return
    odoo.boardProject(scope).then(
      (id) => id && saveView({ ...board, filters: { ...board.filters, project: [String(id)] } }),
      // Asked again next time.
      () => setDone(false)
    )
    // Once, when all is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, done, !!board, !!scope])
}

/** Local edits: each holds until Odoo gives a version of the task later than the one it was made on. */
function usePatches(): Pick<OdooShared, 'patch' | 'patched'> {
  const [patches, setPatches] = useState<Record<number, { on?: string; value: Partial<Task> }>>({})
  const seen = useRef(new Map<number, string>())
  return {
    patch: (id, value) =>
      setPatches((all) => {
        const on = seen.current.get(id)
        return { ...all, [id]: { on, value: { ...(all[id]?.on === on && all[id]?.value), ...value } } }
      }),
    patched: (task) => {
      const patch = patches[task.id]
      const last = seen.current.get(task.id)
      if (task.updated && (!last || new Date(task.updated) > new Date(last))) seen.current.set(task.id, task.updated)
      const later = patch?.on && task.updated && new Date(task.updated) > new Date(patch.on)
      return patch && !later ? { ...task, ...patch.value } : task
    }
  }
}

/** How many tasks each of the user's own views holds. */
function useCounts(views: View[] | undefined, scope: number[] | undefined): Pick<OdooShared, 'counts' | 'counted'> {
  const refresh = useRefresh()
  const [counts, setCounts] = useState<OdooShared['counts']>({})
  const counted = (view: string, count: number) => setCounts((all) => (all[view] === count ? all : { ...all, [view]: count }))
  const own = (views ?? []).filter((v) => !isDefault(v))
  const key = JSON.stringify([own.map((v) => [v.id, queryKey(v)]), scope, refresh])
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!scope) return
    for (const view of own) {
      const question = JSON.stringify([view.id, queryKey(view), scope, refresh])
      if (asked.current.has(question)) continue
      asked.current.add(question)
      // A count is a detail: without it the tab only has its name.
      odoo.count(view, scope).then(
        (n) => counted(view.id, n),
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
/** What a grouped list loads before "Load 50 more": groups need most of their tasks. */
const FULL = 200

/** What a tab loaded, and the query it answers: while another one loads, this list stays. */
interface Loaded {
  query: Query
  page?: Page
  /** Grouped by stage: the stages' names in Odoo's order. */
  stageOrder?: string[]
  columns?: ColumnsLoad
  deadlines?: DeadlineGroup[]
}

async function load(query: Query, layout: View['layout'], group: Group, scope: number[]): Promise<Loaded> {
  if (query.base === 'deadlines') return { query, deadlines: await odoo.deadlines(query, scope) }
  if (layout === 'columns') return { query, columns: await odoo.columns(query, scope) }
  const page = await odoo.list(query, scope)
  while (group !== 'none' && page.next && page.tasks.length < FULL) {
    const more = await odoo.list(query, scope, page.next)
    page.tasks.push(...more.tasks)
    page.next = more.next
  }
  if (group !== 'stage') return { query, page }
  const projectIds = [...new Set(page.tasks.flatMap((t) => (t.project ? [t.project.id] : [])))]
  const stageOrder = projectIds.length ? mergeStages(await odoo.stages(projectIds)).map((c) => c.name) : []
  return { query, page, stageOrder }
}

/** How a tab's list is grouped: a board's by stage (its columns, as rows). */
const groupOf = (view: View, group: Group): Group => (group === 'none' && view.base === 'board' ? 'stage' : group)

/** `/views/:id`: the tabs, the search and filters, then the view's tasks. */
export function ViewPage() {
  const { id } = useParams()
  const { views, scope } = useOdoo()
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!root) return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW))
    observer.observe(root)
    return () => observer.disconnect()
  }, [root])

  const view = views?.find((v) => v.id === id)
  if (views && !view) return <Navigate to="/views/mine" replace />
  return (
    <div ref={setRoot} className="flex min-h-0 flex-1 flex-col">
      {view && scope ? <ViewContent view={view} scope={scope} narrow={narrow} /> : <Loading />}
    </div>
  )
}

function ViewContent({ view, scope, narrow }: { view: View; scope: number[]; narrow: boolean }) {
  const { views = [], saveView, patched, counts, counted } = useOdoo()
  const { search } = useLocation()
  const navigate = useNavigate()
  const [facet, setFacet] = useState<Facet | null>(null)
  // A new view is named, then its first filter picked.
  const [naming, setNaming] = useState<{ id: string; empty?: boolean }>()
  const [newTask, setNewTask] = useState(false)

  const query = readQuery(view, search)
  const layout = hasColumns(view) ? query.layout : 'list'
  const group = groupOf(view, query.group)
  const changed = querySearch(view, query) !== ''
  /** Refines this page: the same entry in the history, a new query. */
  const setQuery = (next: Partial<Query>) => void navigate({ search: querySearch(view, { ...query, ...next }) }, { replace: true })
  const list = useList<Loaded>(view.id, JSON.stringify([view.id, queryKey(query), layout, group, scope]), !changed, () => load(query, layout, group, scope))
  const { query: shown = query, page, stageOrder, columns, deadlines } = list.value ?? {}
  const tasks = (page ?? columns)?.tasks.map(patched)
  const groups = deadlines?.map((g) => ({ ...g, tasks: g.tasks.map(patched) }))
  const open = useOpenTask(view.name, [])

  const own = !isDefault(view)
  useEffect(() => void setTitle(view.name), [view.name])
  // The tab counts what it keeps, whatever is filtered now.
  const held = page ? (!page.next ? page.tasks.length : page.total) : columns ? (!columns.more ? columns.tasks.length : undefined) : deadlines?.reduce((n, g) => n + g.tasks.length, 0)
  useEffect(() => {
    if (own && !changed && !list.waiting && held !== undefined) counted(view.id, held)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own, changed, list.waiting, held, view.id])
  useEffect(() => {
    setCount(own ? counts[view.id] : undefined)
  }, [own, counts, view.id])

  const create = (made: Partial<View>) => {
    const next: View = { base: 'all', text: '', filters: {}, layout: 'list', group: 'none', notify: false, name: 'New view', ...made, id: crypto.randomUUID().slice(0, 8), position: views.length }
    saveView(next)
    setNaming({ id: next.id, empty: !made.base })
    void navigate(viewPath(next), { replace: true })
  }
  const clear = () => setQuery({ text: '', filters: { project: query.filters.project } })
  const setLayout = (to: View['layout']) => {
    const next = { ...view, layout: to }
    saveView(next)
    if (new URLSearchParams(search).has('layout')) void navigate({ search: querySearch(next, { ...query, layout: to }) }, { replace: true })
  }

  const more = page?.next && (
    <LoadMore
      load={async () => {
        const next = await odoo.list(query, scope, page.next)
        list.extend({ query, stageOrder, page: { ...page, tasks: [...page.tasks, ...next.tasks], next: next.next } })
      }}
    />
  )
  const foot = page && (more || view.base === 'all') && (
    <>
      <HeadFact>
        {page.next ? `Showing ${page.tasks.length} of ${page.total.toLocaleString('en')}` : `${page.tasks.length} task${page.tasks.length === 1 ? '' : 's'}`}
      </HeadFact>
      {more}
    </>
  )
  // A Stage filter keeps the columns it names.
  const shownColumns = columns && (query.filters.stage?.length && !columns.personal ? columns.columns.filter((c) => query.filters.stage!.includes(c.name)) : columns.columns)
  // On a board, New task starts in the project on screen.
  const projectOnScreen = query.filters.project?.length === 1 ? Number(query.filters.project[0]) : undefined

  const content = () => {
    if (groups) return groups.length ? <DeadlineList name={view.name} groups={groups} narrow={narrow} /> : <Nothing view={view} query={shown} onClear={clear} />
    if (!tasks) return <Loading />
    if (!tasks.length) return <Nothing view={view} query={shown} onClear={clear} />
    if (columns && shownColumns) return <Board view={view.id} name={view.name} tasks={tasks} columns={shownColumns} personal={columns.personal} narrow={narrow} />
    return <GroupedList name={view.name} tasks={tasks} group={group} stageOrder={stageOrder} foot={foot} narrow={narrow} />
  }

  return (
    <>
      <ViewTabs
        view={view}
        layout={layout}
        narrow={narrow}
        naming={naming?.id}
        setNaming={(id) => {
          if (!id && naming?.empty) setFacet('project')
          setNaming(id ? { id } : undefined)
        }}
        onNew={create}
        onLayout={setLayout}
        onNewTask={() => setNewTask(true)}
      />
      <FilterBar
        query={query}
        changed={changed}
        narrow={narrow}
        waiting={list.waiting}
        facet={facet}
        setFacet={setFacet}
        onText={(text) => setQuery({ text })}
        onFilters={(filters) => setQuery({ filters })}
        onEnter={(text) => {
          const n = taskNumber(text)
          if (n) open(n)
          else if (tasks?.length === 1 && !list.waiting && text.trim() === query.text) open(tasks[0].id)
        }}
        onSave={() => {
          saveView({ ...view, text: query.text, filters: query.filters, group: query.group })
          void navigate({ search: '' }, { replace: true })
          toast.success(`${view.name} saved`)
        }}
        onSaveAs={(name) => create({ name, base: query.base, text: query.text, filters: query.filters, layout, group: query.group })}
      />
      {list.error && <Trouble error={list.error} onRetry={list.retry} stale={list.value && list.at} className="m-3 w-auto" />}
      {!(list.error && !list.value) && (
        <div key={view.id} className={layout === 'columns' ? 'flex min-h-0 flex-1 flex-col' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          {content()}
        </div>
      )}
      <NewTaskDialog open={newTask} onOpenChange={setNewTask} project={projectOnScreen} onCreated={list.retry} />
    </>
  )
}

function Nothing({ view, query, onClear }: { view: View; query: Query; onClear: () => void }) {
  const text = query.text.trim()
  const match = narrowed(query)
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{match ? <SearchIcon /> : <CheckIcon />}</EmptyMedia>
        <EmptyTitle>{match ? (text ? `Nothing matches “${text}”` : `Nothing in ${view.name} matches`) : `Nothing in ${view.name}`}</EmptyTitle>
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
        <Skeleton className="size-3 rounded-full" />
        <Skeleton className="h-3 w-12" />
        <Skeleton className={`h-3 ${width}`} />
      </div>
    ))}
  </div>
)
