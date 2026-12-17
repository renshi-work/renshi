# Pages to start from

Choose by what the person does on the page, not by what the API returns:

| They come to | Start from |
|---|---|
| pick something out of many and act on it | 1. List with filters; 2. Grouped, when the groups mean something |
| go through items one by one and read them (messages, requests, reviews) | `page-reader.md`: list and open item side by side |
| compare many fields across items | 3. Table |
| move items through stages | 4. Board |
| know whether something needs them | `page-dashboard.md`: a few numbers, a trend, what to do now |
| write, create or change something | `page-form.md` |
| read and work on one item | 8. An item's page |
| set the app up | A settings page |

An app often has two of these, each on its route. Take the structure, change the content: a recipe's columns, badges and labels are examples, not a list to fill.

Each recipe is a page (a route's element) around the shared parts below. Swap `loadItems` for the real query (see api.md) and keep the routes, the toolbar, the frame, the states and the row actions.

## The shared parts

```tsx
// app.tsx
import { Navigate, type RouteObject } from 'react-router'
import { ItemList } from './list'
import { ItemPage } from './detail'

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/items" replace /> },
  { path: '/items', element: <ItemList /> },
  { path: '/items/:key', element: <ItemPage /> }
]
```

```tsx
// params.ts: the page's query, defaults left out of the path; a change replaces the page.
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

export function useParam(name: string, fallback = ''): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams()
  const set = (value: string) =>
    setParams((p) => {
      if (value === fallback) p.delete(name)
      else p.set(name, value)
      return p
    }, { replace: true })
  return [params.get(name) ?? fallback, set]
}

/** A repeated param: ?status=Open&status=Done. */
export function useParamList(name: string): [string[], (values: string[]) => void] {
  const [params, setParams] = useSearchParams()
  const set = (values: string[]) =>
    setParams((p) => {
      p.delete(name)
      for (const v of values) p.append(name, v)
      return p
    }, { replace: true })
  return [params.getAll(name), set]
}

/** The search field of a page: it shows every key at once and writes `?q=` a moment after the last one. */
export function useSearchBox(name = 'q') {
  const [q, setQ] = useParam(name)
  const [typed, type] = useState(q)
  const write = useRef(setQ)
  write.current = setQ
  // Our own writes come back as a new `q` later than the keys: only someone else's (Back, a cleared filter) goes to the field.
  const ours = useRef<string[]>([])
  useEffect(() => {
    const at = ours.current.indexOf(q)
    if (at >= 0) ours.current.splice(0, at + 1)
    else type(q)
  }, [q])
  useEffect(() => {
    if (typed === (ours.current.at(-1) ?? q)) return
    const timer = setTimeout(() => {
      ours.current.push(typed)
      write.current(typed)
    }, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed])
  return { q, typed, type }
}
```

```tsx
// data.ts (LINEAR_API_KEY is in package.json's keys)
import { fetch } from '@renshi/app'

export type Item = { key: string; title: string; url: string; status: string; priority?: string; labels: string[] }

export async function linear(query: string, variables?: Record<string, unknown>) {
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { Authorization: '{{LINEAR_API_KEY}}', 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  })
  const json = await res.json()
  if (!res.ok || json.errors) throw new Error('Linear ' + res.status + ': ' + JSON.stringify(json.errors ?? json))
  return json.data
}

/** What goes to a chat or a session: the item, its text from what the page loaded (a list row has no comments). */
export const issueItem = (i: { key: string; title: string; url: string; status: string; priority?: string; labels?: string[]; comments?: { author: string; body: string }[] }) => ({
  key: i.key,
  title: i.title,
  kind: 'Issue',
  meta: [i.status, i.priority].filter(Boolean).join(' · '),
  text: [
    ['Status: ' + i.status, i.priority && 'Priority: ' + i.priority, i.labels?.length && 'Labels: ' + i.labels.join(', ')].filter(Boolean).join('\n'),
    i.comments?.length && '## Comments\n\n' + i.comments.map((c) => '**' + c.author + '**:\n' + c.body).join('\n\n'),
    'Link: ' + i.url
  ].filter(Boolean).join('\n\n'),
  url: i.url,
  path: '/items/' + i.key
})

export async function loadItems(): Promise<Item[]> {
  const data = await linear(`{ viewer { assignedIssues(first: 100, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
    nodes { identifier title url priorityLabel state { name } labels { nodes { name } } }
  } } }`)
  return data.viewer.assignedIssues.nodes.map((i: any) => ({
    key: i.identifier,
    title: i.title,
    url: i.url,
    status: i.state.name,
    priority: i.priorityLabel,
    labels: i.labels.nodes.map((l: any) => l.name)
  }))
}

/** The list's filters, read from its query: the list page and the detail page's previous / next use the same. */
export function filterItems(items: Item[], query: URLSearchParams): Item[] {
  const statuses = query.getAll('status')
  const q = (query.get('q') ?? '').toLowerCase()
  return items.filter((i) => (!statuses.length || statuses.includes(i.status)) && (i.key + ' ' + i.title).toLowerCase().includes(q))
}
```

```tsx
// row.tsx
import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger, Item as Row, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@renshi/ui'
import { AttachToChatMenuItem, draggable, openUrl, startSession } from '@renshi/app'
import { ExternalLinkIcon, MoreHorizontalIcon, PlayIcon } from 'lucide-react'
import { issueItem, type Item } from './data'

export const tone = (priority?: string) => (priority === 'Urgent' ? 'destructive' : priority === 'High' ? 'warning' : 'outline')

export function ItemRow({ item }: { item: Item }) {
  const navigate = useNavigate()
  const location = useLocation()
  const stop = (e: MouseEvent) => e.stopPropagation()
  // Opening pushes a page; the list it came from rides along for previous / next.
  const open = () => navigate('/items/' + item.key, { state: { list: location.search } })
  return (
    <Row size="sm" variant="outline" className="cursor-default" {...draggable(issueItem(item))} onClick={open}>
      <ItemContent>
        <ItemTitle>
          <span className="text-muted-foreground tabular-nums">{item.key}</span>
          {item.title}
        </ItemTitle>
        {item.labels.length > 0 && <ItemDescription>{item.labels.join(' · ')}</ItemDescription>}
      </ItemContent>
      <ItemActions onClick={stop}>
        {item.priority && <Badge variant={tone(item.priority)}>{item.priority}</Badge>}
        <Button size="sm" variant="ghost" onClick={() => startSession(issueItem(item))}>
          <PlayIcon data-icon="inline-start" />
          Start
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="More">
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => startSession(issueItem(item), { prompt: 'Write test cases for it.' })}>Write test cases</DropdownMenuItem>
              <AttachToChatMenuItem object={issueItem(item)} />
              <DropdownMenuItem onSelect={() => openUrl(item.url)}>
                <ExternalLinkIcon />
                Open in Linear
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ItemActions>
    </Row>
  )
}
```

## 1. List with a filter sidebar

`/items?status=In+Progress&q=login`. Search and count in the toolbar, filters in a sidebar on the right (navigation goes on the left).

```tsx
// list.tsx
import { useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle, AppToolbar, AppToolbarSpacer, Button, Checkbox, Empty, EmptyContent, EmptyHeader, EmptyTitle, InputGroup, InputGroupAddon, InputGroupInput, ItemGroup, Label, Skeleton, ViewLayout, ViewLayoutContent, ViewLayoutMain, ViewLayoutSection, ViewLayoutSidebar } from '@renshi/ui'
import { setCount, setTitle, useQuery } from '@renshi/app'
import { SearchIcon } from 'lucide-react'
import { filterItems, loadItems } from './data'
import { useParamList, useSearchBox } from './params'
import { ItemRow } from './row'

export function ItemList() {
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const search = useSearchBox()
  const [statuses, setStatuses] = useParamList('status')
  const { data, error, loading } = useQuery(loadItems)
  const all = data ?? []
  const shown = useMemo(() => filterItems(all, query), [all, query])
  const counts = new Map<string, number>()
  for (const i of all) counts.set(i.status, (counts.get(i.status) ?? 0) + 1)
  const toggle = (s: string) => setStatuses(statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s])
  // Several params at once: one navigation (two setters in one click, the second wins).
  const clear = () => navigate({ search: '' }, { replace: true })

  useEffect(() => {
    setTitle('My tickets')
  }, [])
  useEffect(() => {
    setCount(data?.length)
  }, [data])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <InputGroup className="w-56">
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
          <InputGroupInput placeholder="Search" aria-label="Search" value={search.typed} onChange={(e) => search.type(e.target.value)} />
        </InputGroup>
        <AppToolbarSpacer />
        <span className="text-xs text-muted-foreground tabular-nums">{shown.length} of {all.length}</span>
      </AppToolbar>
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent>
            {error ? (
              <Alert variant="destructive"><AlertTitle>Could not load</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>
            ) : loading && !data ? (
              [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full" />)
            ) : shown.length === 0 ? (
              <Empty>
                <EmptyHeader><EmptyTitle>{all.length ? 'No match' : 'Nothing assigned'}</EmptyTitle></EmptyHeader>
                {all.length > 0 && <EmptyContent><Button variant="outline" size="sm" onClick={clear}>Clear filters</Button></EmptyContent>}
              </Empty>
            ) : (
              <ItemGroup className="gap-2">{shown.map((i) => <ItemRow key={i.key} item={i} />)}</ItemGroup>
            )}
          </ViewLayoutContent>
        </ViewLayoutMain>
        <ViewLayoutSidebar side="right">
          <ViewLayoutSection title="Status" action={statuses.length > 0 && <Button size="xs" variant="link" onClick={() => setStatuses([])}>Reset</Button>}>
            {[...counts].map(([status, n]) => (
              <Label key={status} className="flex items-center gap-2 font-normal">
                <Checkbox checked={statuses.includes(status)} onCheckedChange={() => toggle(status)} />
                <span className="flex-1 truncate">{status}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{n}</span>
              </Label>
            ))}
          </ViewLayoutSection>
        </ViewLayoutSidebar>
      </ViewLayout>
    </div>
  )
}
```

## 2. Grouped list (groups that fold)

The grouping is the page's (`?group=priority`); which groups are folded is the user's habit, kept with `useStored`.

```tsx
const [group, setGroup] = useParam('group', 'status')
const [folded, setFolded] = useStored<string[]>('folded', [])
// In the AppToolbar:
<Select value={group} onValueChange={setGroup}>
  <SelectTrigger size="sm" className="w-36"><SelectValue /></SelectTrigger>
  <SelectContent>
    <SelectGroup>
      <SelectItem value="status">Status</SelectItem>
      <SelectItem value="priority">Priority</SelectItem>
    </SelectGroup>
  </SelectContent>
</Select>
// In ViewLayoutContent, one block per group:
{groups.map(([name, items]) => {
  const id = group + ':' + name
  return (
    <Collapsible key={id} open={!folded.includes(id)} onOpenChange={(open) => setFolded(open ? folded.filter((g) => g !== id) : [...folded, id])}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2">
          <ChevronRightIcon className={cn('transition-transform', !folded.includes(id) && 'rotate-90')} />
          {name}
          <Badge variant="secondary">{items.length}</Badge>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ItemGroup className="mt-2 gap-2">{items.map((i) => <ItemRow key={i.key} item={i} />)}</ItemGroup>
      </CollapsibleContent>
    </Collapsible>
  )
})}
```

## 3. Table

For many fields per item. Edge to edge: `<ViewLayoutContent bleed>` and padding on the first and last cells. A row opens the item like `ItemRow` does.

```tsx
<ViewLayoutContent bleed>
  <Table>
    <TableHeader>
      <TableRow>
        <TableHead className="w-28 pl-6">Key</TableHead>
        <TableHead>Title</TableHead>
        <TableHead className="w-32">Status</TableHead>
        <TableHead className="w-24 text-right">Points</TableHead>
        <TableHead className="w-28 pr-6" />
      </TableRow>
    </TableHeader>
    <TableBody>
      {shown.map((i) => (
        <TableRow key={i.key} className="cursor-default" {...draggable(issueItem(i))} onClick={() => navigate('/items/' + i.key, { state: { list: location.search } })}>
          <TableCell className="pl-6 text-muted-foreground tabular-nums">{i.key}</TableCell>
          <TableCell className="max-w-0"><span className="block truncate">{i.title}</span></TableCell>
          <TableCell><Badge variant="outline">{i.status}</Badge></TableCell>
          <TableCell className="text-right tabular-nums">{i.points ?? '–'}</TableCell>
          <TableCell className="pr-6 text-right" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" variant="ghost" onClick={() => startSession(issueItem(i))}><PlayIcon data-icon="inline-start" />Start</Button>
          </TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
</ViewLayoutContent>
```

## 4. Board (columns by status), switched with the list

`/items?layout=board`: the switch is in the toolbar and in the path. Columns scroll sideways; each column scrolls on its own.

```tsx
const [layout, setLayout] = useParam('layout', 'list')
// In the AppToolbar, after the AppToolbarSpacer:
<ToggleGroup type="single" size="sm" value={layout} onValueChange={(v) => v && setLayout(v)}>
  <ToggleGroupItem value="list">List</ToggleGroupItem>
  <ToggleGroupItem value="board">Board</ToggleGroupItem>
</ToggleGroup>
// Under the AppToolbar, instead of the ViewLayout when layout === 'board':
<div className="flex min-h-0 flex-1 gap-4 overflow-x-auto p-6">
  {columns.map(([status, items]) => (
    <div key={status} className="flex w-72 shrink-0 flex-col gap-2">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {status}
        <span className="tabular-nums">{items.length}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {items.map((i) => (
          <Card key={i.key} size="sm" className="cursor-default" {...draggable(issueItem(i))} onClick={() => navigate('/items/' + i.key, { state: { list: location.search } })}>
            <CardHeader>
              <CardDescription className="tabular-nums">{i.key}</CardDescription>
              <CardTitle className="text-sm font-normal">{i.title}</CardTitle>
              <CardAction onClick={(e) => e.stopPropagation()}>
                <Button size="icon-sm" variant="ghost" aria-label="Start" onClick={() => startSession(issueItem(i))}><PlayIcon /></Button>
              </CardAction>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  ))}
</div>
```

## 5. Summary cards above a list

Only when people act on the numbers; each one filters the list it sits on. For a page of numbers: `page-dashboard.md`.

```tsx
<ViewLayoutContent>
  <div className="@container">
  <div className="grid grid-cols-2 gap-4 @3xl:grid-cols-4">
    {[['Open', open.length], ['In review', review.length], ['Blocked', blocked.length], ['Points left', points]].map(([label, value]) => (
      <Card key={label} size="sm">
        <CardHeader>
          <CardDescription>{label}</CardDescription>
        </CardHeader>
        <CardContent className="text-2xl font-semibold tabular-nums">{value}</CardContent>
      </Card>
    ))}
  </div>
  </div>
  <ItemGroup className="gap-2">…</ItemGroup>
</ViewLayoutContent>
```

## 6. A project for each ticket (data the app keeps)

The user picks, per ticket, the local project they work on it in; Start opens the session there. The choice is kept in the installation's database (`useStored`), so it survives launches.

```tsx
import { Button, Item as Row, ItemActions, ItemContent, ItemTitle, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/ui'
import { startSession, useProjects, useStored } from '@renshi/app'
import { PlayIcon } from 'lucide-react'
import { issueItem, type Item } from './data'

export function ItemRow({ item }: { item: Item }) {
  const projects = useProjects()
  const [assigned, setAssigned] = useStored<Record<string, string>>('projectByTicket', {})
  const project = assigned[item.key]
  return (
    <Row size="sm" variant="outline">
      <ItemContent>
        <ItemTitle>
          <span className="text-muted-foreground tabular-nums">{item.key}</span>
          {item.title}
        </ItemTitle>
      </ItemContent>
      <ItemActions>
        <Select value={project ?? ''} onValueChange={(path) => setAssigned({ ...assigned, [item.key]: path })}>
          <SelectTrigger size="sm" className="w-44">
            <SelectValue placeholder="Project" />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectGroup>
              {projects.map((p) => (
                <SelectItem key={p.path} value={p.path}>{p.name}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button size="sm" variant="ghost" disabled={!project} onClick={() => startSession(issueItem(item), { project })}>
          <PlayIcon data-icon="inline-start" />
          Start
        </Button>
      </ItemActions>
    </Row>
  )
}
```

For richer data (several fields per ticket, links, history), use a table: `schema.ts`, `server.ts` and `useData` (api.md).

## 7. A chart

```tsx
import { Card, CardContent, CardDescription, CardHeader, CardTitle, ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@renshi/ui'
import { Bar, BarChart, CartesianGrid, XAxis } from 'recharts'

const config = { open: { label: 'Open', color: 'var(--chart-1)' }, done: { label: 'Done', color: 'var(--chart-2)' } } satisfies ChartConfig

<Card size="sm">
  <CardHeader>
    <CardDescription>Per sprint</CardDescription>
    <CardTitle className="text-sm font-normal">Bugs</CardTitle>
  </CardHeader>
  <CardContent>
    <ChartContainer config={config} className="h-48 w-full">
      <BarChart data={perSprint} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="sprint" tickLine={false} axisLine={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="open" fill="var(--color-open)" radius={4} />
        <Bar dataKey="done" fill="var(--color-done)" radius={4} />
      </BarChart>
    </ChartContainer>
  </CardContent>
</Card>
```

## 8. An item's page

`/items/:key`. The toolbar has previous / next (they replace the page, so Back returns to the list), where the item sits, and its actions. Esc goes back. Opened straight at its path, it loads the item itself and steps through the default list. An item that does not exist is a 404, and the manifest declares the page (api.md, `pages`): `{ "name": "Issue", "path": "/items/:key", "url": "https://linear.app/*/issue/:key/*" }`. Its comments go to a chat on their own.

```tsx
// detail.tsx
import { useEffect, useMemo } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle, AppToolbar, AppToolbarSpacer, Button, ButtonGroup, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger, Item as Row, ItemActions, ItemContent, ItemGroup, ItemTitle, Skeleton, ViewLayout, ViewLayoutContent, ViewLayoutMain, ViewLayoutSection } from '@renshi/ui'
import { AttachToChatMenuItem, draggable, openUrl, setTitle, startSession, useCommands, useQuery } from '@renshi/app'
import { ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, MoreHorizontalIcon, PlayIcon } from 'lucide-react'
import { filterItems, issueItem, linear, loadItems } from './data'

type Detail = { key: string; title: string; url: string; status: string; comments: { id: string; author: string; body: string }[] }

/** null: Linear has no such issue, or the user may not see it. */
async function loadItem(key: string): Promise<Detail | null> {
  const found = await linear('query ($id: String!) { issue(id: $id) { identifier title url state { name } comments { nodes { id body user { name } } } } }', { id: key }).catch((err: Error) => {
    if (/entity not found/i.test(err.message)) return null
    throw err
  })
  const i = found?.issue
  if (!i) return null
  return {
    key: i.identifier,
    title: i.title,
    url: i.url,
    status: i.state.name,
    comments: i.comments.nodes.map((c: any) => ({ id: c.id, author: c.user?.name ?? 'Linear', body: c.body }))
  }
}

export function ItemPage() {
  const { key = '' } = useParams()
  const navigate = useNavigate()
  const state = useLocation().state as { list?: string } | null
  const { data: item, error, loading } = useQuery(() => loadItem(key), [key])
  const { data: all } = useQuery(loadItems)
  const siblings = useMemo(() => filterItems(all ?? [], new URLSearchParams(state?.list ?? '')), [all, state?.list])
  const index = siblings.findIndex((i) => i.key === key)
  // The next item replaces this page and keeps the list it came from.
  const go = (k: string) => navigate('/items/' + k, { replace: true, state })
  const prev = index > 0 ? () => go(siblings[index - 1].key) : undefined
  const next = index >= 0 && index < siblings.length - 1 ? () => go(siblings[index + 1].key) : undefined
  // Opened from the list: back to it. Opened at its path (a view, a link): to the list.
  const back = () => (state?.list != null ? navigate(-1) : navigate('/items'))

  useEffect(() => {
    setTitle(item ? item.key + ' ' + item.title : key)
  }, [item, key])
  // ⌘K, the keys and the `?` sheet (api.md): Renshi leaves them alone while the user types or a menu is open.
  useCommands([
    {
      title: 'This item',
      commands: [
        ...(prev ? [{ id: 'previous', label: 'Previous item', icon: 'chevron-up', keys: 'k', run: prev }] : []),
        ...(next ? [{ id: 'next', label: 'Next item', icon: 'chevron-down', keys: 'j', run: next }] : []),
        { id: 'back', label: 'Back to the list', icon: 'arrow-left', keys: 'esc', run: back }
      ]
    }
  ])
  // Renshi's "This item can't be opened".
  if (item === null && !loading) throw new Response(null, { status: 404 })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar className="gap-2">
        <ButtonGroup>
          <Button size="icon-sm" variant="outline" aria-label="Previous" disabled={!prev} onClick={prev}><ChevronUpIcon /></Button>
          <Button size="icon-sm" variant="outline" aria-label="Next" disabled={!next} onClick={next}><ChevronDownIcon /></Button>
        </ButtonGroup>
        {index >= 0 && <span className="text-xs text-muted-foreground tabular-nums">{index + 1} / {siblings.length}</span>}
        <span className="text-sm tabular-nums">{key}</span>
        <AppToolbarSpacer />
        {item && (
          <>
            <Button size="sm" variant="ghost" onClick={() => startSession(issueItem(item))}><PlayIcon data-icon="inline-start" />Start</Button>
            <Button size="sm" variant="ghost" onClick={() => openUrl(item.url)}><ExternalLinkIcon data-icon="inline-start" />Open in Linear</Button>
          </>
        )}
      </AppToolbar>
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
              {error ? (
                <Alert variant="destructive"><AlertTitle>Could not load {key}</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>
              ) : !item ? (
                <><Skeleton className="h-7 w-2/3" /><Skeleton className="h-40 w-full" /></>
              ) : (
                <>
                  <h1 className="text-base font-semibold">{item.title}</h1>
                  <ViewLayoutSection title="Comments">
                    <ItemGroup className="gap-2">
                      {item.comments.map((c) => {
                        const object = { title: 'Comment on ' + item.key, kind: 'Comment', meta: c.author, text: c.body + '\n\n' + c.author + ' on ' + item.key + ' (' + item.title + ').\nLink: ' + item.url, url: item.url, path: '/items/' + item.key }
                        return (
                          <Row key={c.id} size="sm" variant="muted" {...draggable(object)}>
                            <ItemContent>
                              <ItemTitle>{c.author}</ItemTitle>
                              <div className="text-sm whitespace-pre-wrap">{c.body}</div>
                            </ItemContent>
                            <ItemActions>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button size="icon-sm" variant="ghost" aria-label="More"><MoreHorizontalIcon /></Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuGroup>
                                    <AttachToChatMenuItem object={object} />
                                  </DropdownMenuGroup>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </ItemActions>
                          </Row>
                        )
                      })}
                    </ItemGroup>
                  </ViewLayoutSection>
                </>
              )}
            </div>
          </ViewLayoutContent>
        </ViewLayoutMain>
      </ViewLayout>
    </div>
  )
}
```

## A settings page

For a few simple choices, declare them in the manifest instead (`settings` as a list, api.md): Renshi draws them. For anything more, `"settings": true` in the manifest and a `/settings` route: a plain form (no toolbar), saved with `useStored`. Renshi shows it in Settings → Apps without its row; the app's other pages read the same values.

```tsx
// settings.tsx
import { useEffect } from 'react'
import { Field, FieldGroup, FieldLabel, Input, ViewLayout, ViewLayoutContent, ViewLayoutMain } from '@renshi/ui'
import { setTitle, useStored } from '@renshi/app'

export function Settings() {
  const [team, setTeam] = useStored('team', '')
  useEffect(() => {
    setTitle('Settings')
  }, [])
  return (
    <ViewLayout>
      <ViewLayoutMain>
        <ViewLayoutContent>
          <FieldGroup className="max-w-md">
            <Field>
              <FieldLabel htmlFor="team">Linear team</FieldLabel>
              <Input id="team" value={team} onChange={(e) => setTeam(e.target.value)} placeholder="QA" />
            </Field>
          </FieldGroup>
        </ViewLayoutContent>
      </ViewLayoutMain>
    </ViewLayout>
  )
}
```
