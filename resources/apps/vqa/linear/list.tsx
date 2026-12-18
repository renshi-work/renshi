import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppToolbar,
  AppToolbarSpacer,
  Button,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  ViewLayout,
  ViewLayoutContent,
  ViewLayoutMain
} from '@renshi/ui'
import { setTitle, useCommands } from '@renshi/app'
import { ChevronRightIcon, ListFilterIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react'
import type { Issue, Tab } from './data'
import {
  facet,
  FILTER_NAMES,
  filterIssues,
  foldKey,
  groupIssues,
  groupRank,
  kindCommands,
  listSearch,
  TABS,
  visibleIssues,
  type FilterKey,
  type Grouping,
  type IssueLinkState,
  type ListParams,
  type Ordering
} from './listing'
import { type Kind } from './options'
import { IssueRow } from './row'
import { useShared } from './shell'

/** `/issues`: the list. Its tab, grouping, ordering, filters and search are the page's query (listing.tsx). */
export function IssueList() {
  const { meta, list, all, params, save, folded, setFolded, focusId, setFocusId } = useShared()
  const location = useLocation()
  const navigationType = useNavigationType()
  const navigate = useNavigate()
  const [menu, setMenu] = useState<{ id: string; kind: Kind } | null>(null)

  // The search field types into its own state (a router update per key would move the caret), and the query follows.
  const [search, setSearch] = useState(params.q)
  // A page reached by Back / Forward / another link brings its own search; our own replaces already match it.
  useEffect(() => {
    if (navigationType !== 'REPLACE') setSearch(params.q)
    // Once per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])
  const live: ListParams = useMemo(() => ({ ...params, q: search }), [params, search])
  const { tab, closed, grouping, ordering, filters } = live

  /** Refines this page: the same entry in the history, a new query. */
  const setList = (patch: Partial<ListParams>) => void navigate({ search: listSearch({ ...live, ...patch }) }, { replace: true })
  const setFilters = (next: ListParams['filters']) => setList({ filters: next })

  useEffect(() => {
    setTitle(TABS.find((t) => t.value === tab)?.name)
  }, [tab])

  const shown = useMemo(() => filterIssues(all, live), [all, live])
  const groups = useMemo(() => groupIssues(shown, grouping, ordering), [shown, grouping, ordering])
  const visible = useMemo(() => visibleIssues(groups, grouping, folded), [groups, folded, grouping])

  const open = (issue: Issue) => {
    setFocusId(issue.id)
    const state: IssueLinkState = { list: listSearch(live) }
    void navigate(`/issues/${issue.identifier}`, { state })
  }

  // Keyboard, as in Linear: j/k move, Enter opens, / searches, s/p/a/l/m/e change a property. Renshi runs the keys
  // and lists them in ⌘K and on the ? sheet.
  const idx = visible.findIndex((i) => i.id === focusId)
  const move = (d: number) => {
    const next = visible[Math.min(visible.length - 1, Math.max(0, idx + d))]
    if (next) setFocusId(next.id)
  }
  const focused = visible[idx]
  useCommands([
    {
      title: 'Issues',
      commands: [
        { id: 'next', label: 'Next issue', icon: 'chevron-down', keys: ['j', 'down'], run: () => move(1) },
        { id: 'previous', label: 'Previous issue', icon: 'chevron-up', keys: ['k', 'up'], run: () => move(-1) },
        ...(focused ? [{ id: 'open', label: 'Open issue', icon: 'arrow-right', keys: ['enter', 'o'], run: () => open(focused) }] : []),
        { id: 'search', label: 'Search issues', icon: 'search', keys: '/', run: () => document.getElementById('issue-search')?.focus() }
      ]
    },
    ...(focused ? [{ title: 'This issue', commands: kindCommands((kind) => setMenu({ id: focused.id, kind })) }] : [])
  ])

  useEffect(() => {
    if (focusId) document.querySelector(`[data-issue="${focusId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focusId])

  // Filter choices come from the loaded issues, with their counts.
  const choices = (k: FilterKey) => {
    const m = new Map<string, { key: string; name: string; icon?: ReactNode; n: number; rank: number }>()
    for (const i of all)
      for (const f of facet(i, k)) {
        const c = m.get(f.key) ?? { ...f, n: 0, rank: groupRank(k, i) }
        c.n++
        m.set(f.key, c)
      }
    return [...m.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
  }
  const toggleFilter = (k: FilterKey, v: string) => {
    const cur = filters[k] ?? []
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]
    setFilters({ ...filters, [k]: next })
  }
  const active = (Object.keys(filters) as FilterKey[]).filter((k) => filters[k]?.length)
  const nameOf = (k: FilterKey, v: string) => choices(k).find((c) => c.key === v)?.name ?? v
  const clearAll = () => {
    setSearch('')
    setList({ filters: {}, q: '' })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <Tabs value={tab} onValueChange={(v) => setList({ tab: v as Tab })}>
          <TabsList variant="line">
            {TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <AppToolbarSpacer />
        <div className="flex items-center gap-2">
          <InputGroup className="w-48">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              id="issue-search"
              placeholder="Search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setList({ q: e.target.value })
              }}
              onKeyDown={(e) => e.key === 'Escape' && (e.target as HTMLInputElement).blur()}
            />
          </InputGroup>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <ListFilterIcon data-icon="inline-start" />
                Filter
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {(Object.keys(FILTER_NAMES) as FilterKey[]).map((k) => (
                <DropdownMenuSub key={k}>
                  <DropdownMenuSubTrigger>{FILTER_NAMES[k]}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
                    {choices(k).map((c) => (
                      <DropdownMenuCheckboxItem
                        key={c.key}
                        checked={filters[k]?.includes(c.key) ?? false}
                        onSelect={(e) => e.preventDefault()}
                        onCheckedChange={() => toggleFilter(k, c.key)}
                      >
                        {c.icon}
                        <span className="flex-1 truncate">{c.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{c.n}</span>
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline">
                <SlidersHorizontalIcon data-icon="inline-start" />
                Display
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-64 flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="font-normal">Grouping</Label>
                <Select value={grouping} onValueChange={(v) => setList({ grouping: v as Grouping })}>
                  <SelectTrigger size="sm" className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="status">Status</SelectItem>
                      <SelectItem value="priority">Priority</SelectItem>
                      <SelectItem value="assignee">Assignee</SelectItem>
                      <SelectItem value="project">Project</SelectItem>
                      <SelectItem value="team">Team</SelectItem>
                      <SelectItem value="none">No grouping</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Label className="font-normal">Ordering</Label>
                <Select value={ordering} onValueChange={(v) => setList({ ordering: v as Ordering })}>
                  <SelectTrigger size="sm" className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="priority">Priority</SelectItem>
                      <SelectItem value="updated">Last updated</SelectItem>
                      <SelectItem value="created">Created</SelectItem>
                      <SelectItem value="due">Due date</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <Label className="flex items-center justify-between gap-2 font-normal">
                Show closed issues
                <Switch size="sm" checked={closed} onCheckedChange={(v) => setList({ closed: v })} />
              </Label>
            </PopoverContent>
          </Popover>
        </div>
      </AppToolbar>
      {active.length > 0 && (
        <AppToolbar className="h-auto min-h-10 flex-wrap gap-2 py-1.5">
          {active.map((k) => (
            <Button key={k} size="xs" variant="secondary" onClick={() => setFilters({ ...filters, [k]: [] })}>
              <span className="text-muted-foreground">{FILTER_NAMES[k]}</span>
              <span className="max-w-48 truncate">{filters[k]!.map((v) => nameOf(k, v)).join(', ')}</span>
              <XIcon data-icon="inline-end" />
            </Button>
          ))}
          <Button size="xs" variant="link" onClick={clearAll}>
            Clear
          </Button>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {shown.length} of {all.length}
          </span>
        </AppToolbar>
      )}
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent bleed className="pt-0">
            {list.error || meta.error ? (
              <div className="px-6 pt-6">
                <Alert variant="destructive">
                  <AlertTitle>Could not load</AlertTitle>
                  <AlertDescription>{String(list.error ?? meta.error)}</AlertDescription>
                </Alert>
              </div>
            ) : list.loading && !list.data ? (
              <div className="flex flex-col gap-2 px-4 pt-4">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : shown.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{all.length ? 'No match' : tab === 'assigned' ? 'No issues assigned to you' : 'No issues'}</EmptyTitle>
                </EmptyHeader>
                {all.length > 0 && (
                  <EmptyContent>
                    <Button variant="outline" size="sm" onClick={clearAll}>
                      Clear filters
                    </Button>
                  </EmptyContent>
                )}
              </Empty>
            ) : (
              <div className="flex flex-col">
                {groups.map((g) => {
                  const key = foldKey(grouping, g)
                  const isOpen = !folded.includes(key)
                  const rows = g.issues.map((i) => (
                    <IssueRow
                      key={i.id}
                      issue={i}
                      meta={meta.data}
                      focused={i.id === focusId}
                      menu={menu?.id === i.id ? menu.kind : null}
                      setMenu={(kind) => setMenu(kind ? { id: i.id, kind } : null)}
                      onOpen={() => open(i)}
                      onFocus={() => setFocusId(i.id)}
                      onSave={(input) => save(i, input)}
                    />
                  ))
                  if (grouping === 'none')
                    return (
                      <div key={g.key} className="flex flex-col">
                        {rows}
                      </div>
                    )
                  return (
                    <Collapsible
                      key={g.key}
                      open={isOpen}
                      onOpenChange={(o) => setFolded(o ? folded.filter((x) => x !== key) : [...folded, key])}
                    >
                      <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="sm" className="w-full justify-start rounded-none bg-muted px-4">
                          <ChevronRightIcon className={cn('transition-transform', isOpen && 'rotate-90')} />
                          {g.icon}
                          {g.name}
                          <span className="text-xs text-muted-foreground tabular-nums">{g.issues.length}</span>
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="flex flex-col">{rows}</CollapsibleContent>
                    </Collapsible>
                  )
                })}
              </div>
            )}
          </ViewLayoutContent>
        </ViewLayoutMain>
      </ViewLayout>
    </div>
  )
}
