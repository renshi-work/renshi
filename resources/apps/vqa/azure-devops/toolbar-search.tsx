import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Command, CommandInput, CommandItem, CommandList, Popover, PopoverContent, PopoverTrigger, Spinner, ToggleGroup, Tooltip, TooltipTrigger } from '@renshi/ui'
import { openUrl, useQuery, useRefresh, useStored } from '@renshi/app'
import {
  BookOpenTextIcon,
  ChevronRightIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  IterationCwIcon,
  ListFilterIcon,
  ListIcon,
  SearchIcon
} from 'lucide-react'
import { ado, fits } from './data'
import { findView, querySearch, shortcutKey, viewPath } from './listing'
import { asAdoError, PersonMark, StateMark, TypeMark } from './parts'
import { useApp, useNewView, useOpenItem } from './shared'
import type { Choice, Filters, FoundItem, FoundItems, Person, PullRequest, Query, Snippet, WikiPage, WorkItem } from './types'
import { Button, CommandGroup, ToggleGroupItem, TooltipContent } from './ui'

/**
 * The lens at the end of the toolbar (and `/`): one search across the projects the lists cover. Work items by any
 * field (Azure DevOps' search), pull requests, wiki pages, and the places of the app: views, saved queries, sprints and
 * people (those two open a view of the work items in them). Nothing typed, the work items opened last and the views.
 */

/** How long the search waits for the next key before asking. */
const PAUSE = 250
/** What a source shows among the others; picked alone, all it found. */
const SOME = { items: 6, prs: 4, wiki: 4, places: 4 }
/** A kept answer this young is shown without asking again. */
const FRESH = 60_000
const ALL: Query = { base: 'all', text: '', filters: {} }

/** What the search covers: everything, or one source to see all it found. */
type Only = 'all' | 'items' | 'prs' | 'wiki'
const ONLY: Record<Only, string> = { all: 'All', items: 'Work items', prs: 'Pull requests', wiki: 'Wiki' }

export function ToolbarSearch() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || !shortcutKey(e)) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Search">
              <SearchIcon />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Search · /</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-lg max-w-(--radix-popover-content-available-width) p-0">
        {open && <ToolbarSearchPanel onDone={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  )
}

/** Answers kept while the app runs, by source and question. */
const kept = new Map<string, { at: number; value: unknown }>()

/** A source's answer to `question` (null: nothing to ask). While the next one comes, the last one shown stays. */
function useFound<T>(source: string, question: unknown[] | null, load: () => Promise<T>) {
  const refresh = useRefresh()
  const id = question && JSON.stringify([source, refresh, ...question])
  const [, update] = useState(0)
  const [failed, setFailed] = useState<{ id: string; error: string }>()
  useEffect(() => {
    if (!id) return
    const old = kept.get(id)
    if (old && Date.now() - old.at < FRESH) return
    let live = true
    load().then(
      (value) => {
        kept.set(id, { at: Date.now(), value })
        if (live) update((n) => n + 1)
      },
      (e: unknown) => live && setFailed({ id, error: asAdoError(e).message })
    )
    return () => {
      live = false
    }
    // The id says everything the load depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const answer = id ? (kept.get(id)?.value as T | undefined) : undefined
  const last = useRef<T>(undefined)
  if (answer !== undefined) last.current = answer
  if (!id) last.current = undefined
  const error = id && failed?.id === id ? failed.error : undefined
  return { value: answer ?? last.current, waiting: !!id && answer === undefined && !error, error }
}

function ToolbarSearchPanel({ onDone }: { onDone: () => void }) {
  const { scope = [], views = [], me } = useApp()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const newView = useNewView()
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const [only, setOnly] = useState<Only>('all')
  // The types picked among the work items found, for the words they were picked for.
  const [picked, setPicked] = useState<{ asked: string; types: string[] }>()
  useEffect(() => {
    const typed = text.trim()
    // Cleared: at once.
    if (!typed) return setAsked('')
    const timer = setTimeout(() => setAsked(typed), PAUSE)
    return () => clearTimeout(timer)
  }, [text])
  const typing = text.trim() !== asked
  const types = picked?.asked === asked ? picked.types : []
  const setTypes = (t: string[]) => setPicked({ asked, types: t })
  // The short groups (views, saved queries, sprints, people) shown whole, for the words they were opened for.
  const [opened, setOpened] = useState<{ asked: string; groups: string[] }>()
  const whole = (group: string) => opened?.asked === asked && opened.groups.includes(group)
  const openGroup = (group: string) => setOpened({ asked, groups: [...(opened?.asked === asked ? opened.groups : []), group] })
  /** The first matches of a short group, or all of them once opened, and the row that opens it. */
  const some = <T,>(group: string, label: string, all: T[]) => ({
    shown: whole(group) ? all : all.slice(0, SOME.places),
    more: !whole(group) && all.length > SOME.places && <MoreOf label={`Show all ${all.length} ${label}`} onSelect={() => openGroup(group)} />
  })
  const has = (o: Only) => !!asked && (only === 'all' || only === o)
  const where = scope.map((s) => s.project)

  // ---- the sources ----

  const [recentIds] = useStored<number[]>('recent', [])
  const firstIds = recentIds.slice(0, 5)
  const recent = useQuery(async () => (firstIds.length ? ado.byIds(firstIds) : []), [firstIds.join()], { key: 'toolbar-search-recent', fresh: FRESH })
  const items = useFound('items', has('items') ? [asked, where] : null, () => ado.findItems(asked, scope))
  // A type picked: those of it, the types' counts staying those of every one found.
  const typed = useFound('items', has('items') && types.length ? [asked, where, types] : null, () => ado.findItems(asked, scope, types))
  const shownItems = types.length ? typed : items
  const prs = useFound('prs', has('prs') ? [asked, where] : null, () => ado.findPullRequests(asked, scope))
  const wiki = useFound('wiki', has('wiki') ? [asked, where] : null, () => ado.findWikiPages(asked, scope))
  const places = only === 'all' && !!asked
  const queries = useFound('queries', places ? [asked, scope] : null, async () => (await ado.savedQueries(scope, { text: asked })).items)
  const sprints = useFound('sprints', places ? [scope] : null, async () => (await ado.choices('iteration', ALL, scope)).items)
  const people = useFound('people', places && asked.length >= 2 ? [asked, scope] : null, async () => (await ado.choices('assignee', ALL, scope, { text: asked })).items.filter((c) => c.value !== 'none'))

  // "Load more" of the work items, picked alone: the pages after the first, for the question on screen.
  const question = JSON.stringify([asked, where, types])
  const [pages, setPages] = useState<{ question: string; found: FoundItems }>()
  const [loadingMore, setLoadingMore] = useState(false)
  const extra = pages?.question === question ? pages.found : undefined
  const first = shownItems.value
  const foundItems = [...(first?.items ?? []), ...(extra?.items ?? [])]
  const next = extra ? extra.next : first?.next
  const loadMore = async () => {
    if (next === undefined) return
    setLoadingMore(true)
    try {
      const more = await ado.findItems(asked, scope, types, next)
      setPages({ question, found: { ...more, items: [...(extra?.items ?? []), ...more.items] } })
    } catch {
      // The row stays: pressing it again asks again.
    }
    setLoadingMore(false)
  }

  // ---- what each row does ----

  const shownIds = (asked ? foundItems.map((f) => f.item) : (recent.data ?? [])).map((i) => i.id)
  const openItem = useOpenItem(asked ? `Search “${asked}”` : 'Recent', shownIds)
  const go = (act: () => void) => {
    onDone()
    act()
  }
  /** A view listing these filters: the one on screen when it lists work items by filters, else the first that does. */
  const showIn = (name: string, filters: Filters) => {
    const here = pathname.startsWith('/views/') ? findView(views, decodeURIComponent(pathname.slice('/views/'.length))) : undefined
    const target = here?.base === 'all' ? here : views.find((v) => v.base === 'all')
    if (!target) return newView({ name, filters }, false)
    void navigate(viewPath(target) + querySearch(target, { base: target.base, text: target.text, filters }))
  }
  const openQuery = (q: { id: string; name: string; project: string }) => {
    const view = views.find((v) => v.adoQuery?.id === q.id)
    if (view) void navigate(viewPath(view))
    else newView({ name: q.name, base: 'query', adoQuery: { id: q.id, project: q.project } }, false)
  }

  // ---- what shows ----

  const words = asked.toLowerCase()
  const matchedViews = asked ? views.filter((v) => fits(words, v.name)) : views
  const matchedSprints = (sprints.value ?? []).filter((s) => fits(words, s.label, s.value.split('\\').join(' ')))
  const limit = (n: number) => (only === 'all' ? n : Infinity)
  const projects = [...new Set(where)]
  const many = projects.length > 1
  // The search covers the projects the app was set up with, whatever view is open: the box says so.
  const across = many ? `all ${projects.length} projects` : projects.length ? `all of ${projects[0]}` : ''
  const waiting = typing || [items, typed, prs, wiki, queries, people].some((s) => s.waiting)
  const counted = (label: string, n: number | undefined, more?: boolean) => (n ? `${label} · ${n}${more ? '+' : ''}` : label)

  const groups: ReactNode[] = []
  if (!asked) {
    if (recent.data?.length)
      groups.push(
        <CommandGroup key="recent" heading="Recent">
          {recent.data.map((item) => (
            <ItemRow key={item.id} item={item} many={many} onSelect={() => go(() => openItem(item.id))} />
          ))}
        </CommandGroup>
      )
  }
  if (only === 'all' && matchedViews.length) {
    const { shown, more } = asked ? some('views', 'views', matchedViews) : { shown: matchedViews, more: null }
    groups.push(
      <CommandGroup key="views" heading="Views">
        {shown.map((v) => (
          <CommandItem key={v.id} value={`view:${v.id}`} onSelect={() => go(() => void navigate(viewPath(v)))}>
            {v.adoQuery ? <ListFilterIcon /> : <ListIcon />}
            <span className="truncate">{v.name}</span>
          </CommandItem>
        ))}
        {more}
      </CommandGroup>
    )
  }
  if (has('items')) {
    const shown = foundItems.slice(0, limit(SOME.items))
    const total = shownItems.value?.total
    groups.push(
      <CommandGroup key="items" heading={counted(shownItems.value?.plain ? 'Work items, by title and description' : 'Work items', total)}>
        {only === 'items' && !!items.value?.types.length && (
          <ToggleGroup type="multiple" size="sm" variant="outline" spacing={1} className="flex-wrap px-2 py-1" value={types} onValueChange={setTypes} aria-label="Types">
            {items.value.types.map((t) => (
              <ToggleGroupItem key={t.name} value={t.name}>
                {t.name}
                <span className="text-muted-foreground tabular-nums">{t.count}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {shown.map((f) => (
          <ItemRow key={f.item.id} item={f.item} match={f.match} many={many} onSelect={() => go(() => openItem(f.item.id))} />
        ))}
        <Status source={shownItems} empty="No work item found" count={shown.length} />
        {only === 'all' && foundItems.length > shown.length && <MoreOf label="Show all work items" onSelect={() => setOnly('items')} />}
        {only === 'items' && next !== undefined && (
          <CommandItem value="@more-items" disabled={loadingMore} className="text-muted-foreground" onSelect={() => void loadMore()}>
            {loadingMore ? <Spinner className="size-3.5" /> : <ListIcon />}
            {loadingMore ? 'Loading' : 'Load more'}
          </CommandItem>
        )}
      </CommandGroup>
    )
  }
  if (has('prs')) {
    const all = prs.value ?? []
    const shown = all.slice(0, limit(SOME.prs))
    if (only === 'prs' || shown.length || prs.error)
      groups.push(
        <CommandGroup key="prs" heading={counted('Pull requests', all.length)}>
          {shown.map((pr) => (
            <PullRequestRow key={`${pr.project}:${pr.id}`} pr={pr} many={many} onSelect={() => go(() => openUrl(pr.url))} />
          ))}
          <Status source={prs} empty="No pull request found" count={shown.length} />
          {only === 'all' && all.length > shown.length && <MoreOf label="Show all pull requests" onSelect={() => setOnly('prs')} />}
        </CommandGroup>
      )
  }
  if (has('wiki')) {
    const all = wiki.value ?? []
    const shown = all.slice(0, limit(SOME.wiki))
    if (only === 'wiki' || shown.length || wiki.error)
      groups.push(
        <CommandGroup key="wiki" heading={counted('Wiki pages', all.length)}>
          {shown.map((page) => (
            <WikiRow key={page.url} page={page} many={many} onSelect={() => go(() => openUrl(page.url))} />
          ))}
          <Status source={wiki} empty="No wiki page found" count={shown.length} />
          {only === 'all' && all.length > shown.length && <MoreOf label="Show all wiki pages" onSelect={() => setOnly('wiki')} />}
        </CommandGroup>
      )
  }
  if (places) {
    const savedQueries = some('queries', 'saved queries', queries.value ?? [])
    if (savedQueries.shown.length)
      groups.push(
        <CommandGroup key="queries" heading="Saved queries">
          {savedQueries.shown.map((q) => (
            <CommandItem key={`${q.project}:${q.id}`} value={`query:${q.project}:${q.id}`} onSelect={() => go(() => openQuery(q))}>
              <ListFilterIcon />
              <span className="truncate">{q.name}</span>
              <Quiet>{[many && q.project, q.folder].filter(Boolean).join(' · ')}</Quiet>
            </CommandItem>
          ))}
          {savedQueries.more}
        </CommandGroup>
      )
    const matched = some('sprints', 'sprints', matchedSprints)
    if (matched.shown.length)
      groups.push(
        <CommandGroup key="sprints" heading="Sprints">
          {matched.shown.map((s) => (
            <CommandItem key={s.value} value={`sprint:${s.value}`} onSelect={() => go(() => showIn(s.label, { iteration: [s.value] }))}>
              <IterationCwIcon />
              <span className="truncate">{s.label}</span>
              <Quiet>{s.hint}</Quiet>
            </CommandItem>
          ))}
          {matched.more}
        </CommandGroup>
      )
    const persons = some('people', 'people', people.value ?? [])
    if (persons.shown.length)
      groups.push(
        <CommandGroup key="people" heading="Assigned to">
          {persons.shown.map((p) => (
            <PersonRow key={p.value} choice={p} me={me} onSelect={() => go(() => showIn(`Assigned to ${p.label}`, { assignee: [p.value], state: ['@open'] }))} />
          ))}
          {persons.more}
        </CommandGroup>
      )
  }

  return (
    <Command shouldFilter={false} loop>
      <CommandInput placeholder={across ? `Search ${across}…` : 'Search work items, pull requests, wiki…'} value={text} onValueChange={setText} />
      <div className="flex items-center gap-2 px-2 pt-1">
        <ToggleGroup type="single" size="sm" spacing={1} value={only} onValueChange={(o) => o && setOnly(o as Only)} aria-label="Search in">
          {(Object.keys(ONLY) as Only[]).map((o) => (
            <ToggleGroupItem key={o} value={o}>
              {ONLY[o]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {asked && waiting && <Spinner aria-label="Searching" className="ml-auto size-3.5 text-muted-foreground" />}
      </div>
      <CommandList className="max-h-112">
        {groups}
        {!groups.length && <p className="px-3 py-6 text-center text-muted-foreground">{asked ? (waiting ? 'Searching…' : 'Nothing found') : `Type to search the work items, pull requests and wiki pages of ${across || 'your projects'}, not only this view`}</p>}
      </CommandList>
    </Command>
  )
}

/** Why a source shows nothing: on its way, failed, or found none. The spinner beside the source buttons is the only
 * one while searching, so "Searching…" here is plain text. */
function Status({ source, empty, count }: { source: { waiting: boolean; error?: string; value?: unknown }; empty: string; count: number }) {
  if (count) return null
  if (source.error) return <p className="px-2 py-1.5 text-muted-foreground">{source.error}</p>
  return <p className="px-2 py-1.5 text-muted-foreground">{source.waiting ? 'Searching…' : empty}</p>
}

const MoreOf = ({ label, onSelect }: { label: string; onSelect: () => void }) => (
  <CommandItem value={`@${label}`} className="text-muted-foreground" onSelect={onSelect}>
    <ChevronRightIcon />
    {label}
  </CommandItem>
)

/** Quiet text at the end of a row. */
const Quiet = ({ children }: { children: ReactNode }) => (children ? <span className="ml-auto shrink-0 truncate pl-2 text-muted-foreground">{children}</span> : null)

/** A passage found, its matched words in the text's own color. */
const Passage = ({ snippet, field }: { snippet: Snippet; field?: string }) => (
  <span className="line-clamp-2 wrap-anywhere text-muted-foreground">
    {field && <>{field}: </>}
    {snippet.map((p, i) =>
      p.hit ? (
        <span key={i} className="font-medium text-foreground">
          {p.text}
        </span>
      ) : (
        p.text
      )
    )}
  </span>
)

/** Two lines: what it is, and what tells it apart (where the words are, its place). */
const Lines = ({ title, under }: { title: ReactNode; under?: ReactNode }) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span className="flex min-w-0 items-center gap-2">{title}</span>
    {under}
  </span>
)

function ItemRow({ item, match, many, onSelect }: { item: WorkItem; match?: FoundItem['match']; many: boolean; onSelect: () => void }) {
  return (
    <CommandItem value={`item:${item.id}`} onSelect={onSelect} className="items-start">
      <TypeMark type={item.type} className="mt-0.5" />
      <Lines
        title={
          <>
            <span className="shrink-0 text-muted-foreground tabular-nums">{item.id}</span>
            <span className="truncate">{item.title}</span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-muted-foreground">
              {many && item.project}
              <StateMark state={item.state} />
              {item.state.name}
            </span>
          </>
        }
        under={match && <Passage snippet={match.snippet} field={match.field} />}
      />
    </CommandItem>
  )
}

const PR_ICONS = { active: GitPullRequestIcon, draft: GitPullRequestDraftIcon, completed: GitMergeIcon, abandoned: GitPullRequestClosedIcon }
const PR_STATUS = { active: 'Open', draft: 'Draft', completed: 'Merged', abandoned: 'Abandoned' }

function PullRequestRow({ pr, many, onSelect }: { pr: PullRequest; many: boolean; onSelect: () => void }) {
  const Icon = PR_ICONS[pr.status]
  return (
    <CommandItem value={`pr:${pr.project}:${pr.id}`} onSelect={onSelect} className="items-start">
      <Icon aria-label={PR_STATUS[pr.status]} className={pr.status === 'active' ? 'mt-0.5 text-success' : 'mt-0.5 text-muted-foreground'} />
      <Lines
        title={
          <>
            <span className="shrink-0 text-muted-foreground tabular-nums">!{pr.id}</span>
            <span className="truncate">{pr.title}</span>
            <Quiet>{PR_STATUS[pr.status]}</Quiet>
          </>
        }
        under={
          <span className="truncate text-muted-foreground">
            {[many ? `${pr.project} / ${pr.repo}` : pr.repo, `${pr.branch} → ${pr.target}`, pr.author?.name].filter(Boolean).join(' · ')}
          </span>
        }
      />
    </CommandItem>
  )
}

function WikiRow({ page, many, onSelect }: { page: WikiPage; many: boolean; onSelect: () => void }) {
  return (
    <CommandItem value={`wiki:${page.url}`} onSelect={onSelect} className="items-start">
      <BookOpenTextIcon className="mt-0.5" />
      <Lines
        title={
          <>
            <span className="truncate">{page.title}</span>
            <Quiet>{[many && page.project, page.wiki, page.folders].filter(Boolean).join(' / ')}</Quiet>
          </>
        }
        under={page.snippet && <Passage snippet={page.snippet} />}
      />
    </CommandItem>
  )
}

function PersonRow({ choice, me, onSelect }: { choice: Choice; me?: Person; onSelect: () => void }) {
  const person = choice.value === 'me' ? me : choice.person
  return (
    <CommandItem value={`person:${choice.value}`} onSelect={onSelect}>
      <PersonMark person={person} />
      <span className="truncate">{choice.label}</span>
      <Quiet>{person?.unique}</Quiet>
    </CommandItem>
  )
}
