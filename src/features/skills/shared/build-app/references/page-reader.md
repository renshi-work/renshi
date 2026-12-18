# A page for reading: the list and the open item side by side

For items people go through one after the other and read (messages, requests, reviews, articles, alerts). `/requests?view=unread&q=export` is the list, `/requests/R-12?view=unread` the same list with an item open. The list is the parent route and stays mounted, so its place is kept. In a pane under 768 px the two take turns: the list, then the item with a link back.

What to keep when you adapt it:
- The row is one `button` with no action inside: the actions are on the open item, where there is room. This is the one list without Start on each row.
- Three lines at most per row: who and when, what, a preview. Unread is weight and a dot, not a colour.
- Opening an item marks it read. Closing or archiving it goes on to the next one at once, with Undo, and puts it back when the service refuses.
- Of several messages the last is open and the ones before are a line each, with who and when: never hidden behind a count alone. Over about ten, fold the middle ones behind "Show 8 earlier messages" and keep the first.
- A row names the other person: in a Sent or Assigned list that is who it went to ("To Lena Vogt"), not "Me"; when the list does not say, ask for it with the rows on screen.
- The actions stay there when the item itself does not load: one can still archive or delete it.
- The text column is `max-w-2xl`; the pane takes the rest.
- Its keys come from `useCommands`: the app's package.json says `"sdk": "^1.3"`.

Folders or labels (more than 3 views): put them in a `ViewLayoutSidebar side="left"` that shows from `@6xl:`, and in a `Select` in the toolbar under that width. A reply is written under the last message (`page-form.md`), not in a dialog.

```tsx
// app.tsx
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/requests" replace /> },
  {
    path: '/requests',
    element: <Reader />,
    children: [
      { index: true, element: <NothingOpen /> },
      { path: ':id', element: <RequestPane /> }
    ]
  }
]
```

`data.ts` gives `loadRequests(view, q, limit)` → `{ rows, total }`, `loadRequest(id)` → the item with its messages or `null`, `markRead`, `close`, `reopen`, and `requestItem(request)` (the item for a chat); `params.ts` is in `layouts.md`.

```tsx
// reader.tsx
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useOutlet, useParams } from 'react-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, AppToolbar, AppToolbarSpacer, Button, cn, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, InputGroup, InputGroupAddon, InputGroupInput, Skeleton, Spinner, Tabs, TabsList, TabsTrigger, toast } from '@renshi/ui'
import { draggable, setTitle, useCommands, useQuery } from '@renshi/app'
import { format, isThisYear, isToday } from 'date-fns'
import { InboxIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { close, loadRequests, markRead, reopen, requestItem, type Request } from './data'
import { useParam, useSearchBox } from './params'

const PAGE = 50
/** Today: the hour; this year: the day; else the date. */
const when = (at: string) => format(new Date(at), isToday(new Date(at)) ? 'HH:mm' : isThisYear(new Date(at)) ? 'd MMM' : 'd MMM yyyy')

/** What the open item gets from the list around it. */
export interface ReaderContext {
  previous?: () => void
  next?: () => void
  close: (request: Request) => void
}

export function Reader() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { search } = useLocation()
  const [view, setView] = useParam('view', 'all')
  const { q, typed, type } = useSearchBox()
  const [limit, setLimit] = useState(PAGE)
  const { data, error, loading, reload } = useQuery(() => loadRequests(view, q, limit), [view, q, limit], { key: 'requests' })
  // What the user just did shows before the service answers: closed rows gone, opened ones read.
  const [gone, setGone] = useState<string[]>([])
  const [read, setRead] = useState<string[]>([])
  const rows = (data?.rows ?? []).filter((r) => !gone.includes(r.id))
  const at = rows.findIndex((r) => r.id === id)

  useEffect(() => {
    if (!id) setTitle('Requests')
  }, [id])
  // Opening is reading.
  useEffect(() => {
    if (!id) return
    setRead((before) => [...before, id])
    markRead(id).catch(() => undefined)
  }, [id])

  const open = (to: string, replace = false) => navigate({ pathname: '/requests/' + to, search }, { replace })
  const step = (by: number) => (at >= 0 && rows[at + by] ? () => open(rows[at + by].id, true) : undefined)
  /** Done at once, with a way back; put back when the service refuses. */
  const closeRequest = async (request: Request) => {
    const after = rows[at + 1] ?? rows[at - 1]
    setGone((before) => [...before, request.id])
    navigate({ pathname: after ? '/requests/' + after.id : '/requests', search }, { replace: true })
    const back = () => setGone((before) => before.filter((g) => g !== request.id))
    try {
      await close(request.id)
      toast('Request closed', { action: { label: 'Undo', onClick: () => void reopen(request.id).then(() => { back(); reload(); open(request.id) }) } })
    } catch (err) {
      back()
      toast.error('Could not close ' + request.id, { description: (err as Error).message })
    }
  }

  // j / k walk the list, Esc goes back to it: Renshi runs the keys (never while typing or with a menu open) and lists
  // them in ⌘K and on `?`.
  const first = rows[0]
  const next = at < 0 ? first && (() => open(first.id)) : step(1)
  const previous = step(-1)
  useCommands([
    {
      title: 'Requests',
      commands: [
        ...(next ? [{ id: 'next', label: 'Next request', icon: 'chevron-down', keys: 'j', run: next }] : []),
        ...(previous ? [{ id: 'previous', label: 'Previous request', icon: 'chevron-up', keys: 'k', run: previous }] : []),
        ...(id ? [{ id: 'back', label: 'Back to the list', icon: 'arrow-left', keys: 'esc', run: () => navigate({ pathname: '/requests', search }) }] : [])
      ]
    }
  ])
  // The open row stays in sight as the keys move it.
  useEffect(() => {
    if (id) document.getElementById('row-' + id)?.scrollIntoView({ block: 'nearest' })
  }, [id])

  const pane = useOutlet({ previous: step(-1), next: step(1), close: closeRequest } satisfies ReaderContext)
  return (
    <div className="@container flex min-h-0 flex-1">
      {/* Side by side from 768 px of pane; under it, the list or the open item. */}
      <div className={cn('min-h-0 w-full flex-col border-r @3xl:flex @3xl:w-88 @3xl:shrink-0', id ? 'hidden' : 'flex')}>
        <AppToolbar className="gap-2">
          <Tabs value={view} onValueChange={setView}>
            <TabsList variant="line">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="unread">Unread</TabsTrigger>
            </TabsList>
          </Tabs>
          <AppToolbarSpacer />
          <Button size="sm" onClick={() => navigate('/new')}><PlusIcon data-icon="inline-start" />New</Button>
        </AppToolbar>
        <div className="border-b p-2">
          <InputGroup>
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput aria-label="Search" placeholder="Search" value={typed} onChange={(e) => { type(e.target.value); setLimit(PAGE) }} />
          </InputGroup>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && !data ? (
            <Alert variant="destructive" className="m-2 w-auto">
              <AlertTitle>Could not load the requests</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
              <AlertAction><Button size="sm" variant="outline" onClick={reload}>Try again</Button></AlertAction>
            </Alert>
          ) : !data ? (
            [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="flex flex-col gap-2 border-b px-4 py-3"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-full" /></div>)
          ) : rows.length === 0 ? (
            <Empty>
              <EmptyHeader><EmptyTitle>{q ? 'No match' : view === 'unread' ? 'All read' : 'No requests'}</EmptyTitle></EmptyHeader>
              {q && <EmptyContent><Button size="sm" variant="outline" onClick={() => type('')}>Clear search</Button></EmptyContent>}
            </Empty>
          ) : (
            <>
              {rows.map((r) => <RequestRow key={r.id} request={r} open={r.id === id} unread={r.unread && !read.includes(r.id)} onOpen={() => open(r.id)} />)}
              {data.total > data.rows.length && (
                <div className="p-3 text-center">
                  <Button size="sm" variant="ghost" disabled={loading} onClick={() => setLimit(limit + PAGE)}>{loading && <Spinner data-icon="inline-start" />}Show more</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <div className={cn('min-h-0 min-w-0 flex-1 flex-col @3xl:flex', id ? 'flex' : 'hidden')}>{pane}</div>
    </div>
  )
}

/** One button: no action of its own inside, they are on the open item. */
function RequestRow({ request, open, unread, onOpen }: { request: Request; open: boolean; unread: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      id={'row-' + request.id}
      aria-current={open || undefined}
      className={cn('flex w-full flex-col gap-0.5 border-b px-4 py-2.5 text-left text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset', open && 'bg-accent hover:bg-accent')}
      {...draggable(requestItem(request))}
      onClick={onOpen}
    >
      <span className="flex w-full items-baseline gap-2">
        {unread && <span className="size-2 shrink-0 self-center rounded-full bg-primary"><span className="sr-only">Unread</span></span>}
        <span className={cn('min-w-0 flex-1 truncate', unread ? 'font-semibold' : 'text-muted-foreground')}>{request.from}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{when(request.at)}</span>
      </span>
      <span className={cn('w-full truncate', unread && 'font-medium', !request.title && 'text-muted-foreground')}>{request.title || 'No title'}</span>
      <span className="w-full truncate text-xs text-muted-foreground">{request.preview}</span>
    </button>
  )
}

export function NothingOpen() {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon"><InboxIcon /></EmptyMedia>
        <EmptyTitle>Nothing open</EmptyTitle>
      </EmptyHeader>
    </Empty>
  )
}
```

```tsx
// pane.tsx
import { useEffect, useState } from 'react'
import { Link, useLocation, useOutletContext, useParams } from 'react-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, AppToolbar, AppToolbarSpacer, Button, ButtonGroup, cn, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger, Skeleton, Tooltip, TooltipContent, TooltipTrigger } from '@renshi/ui'
import { AttachToChatMenuItem, openUrl, setTitle, startSession, useQuery } from '@renshi/app'
import { format, isThisYear, isToday } from 'date-fns'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, MoreHorizontalIcon, PlayIcon } from 'lucide-react'
import { loadRequest, requestItem, type Message } from './data'
import type { ReaderContext } from './reader'

const when = (at: string) => format(new Date(at), isToday(new Date(at)) ? 'HH:mm' : isThisYear(new Date(at)) ? 'EEE d MMM, HH:mm' : 'd MMM yyyy, HH:mm')

export function RequestPane() {
  const { id = '' } = useParams()
  const { search } = useLocation()
  const { previous, next, close } = useOutletContext<ReaderContext>()
  const { data, error, loading, reload } = useQuery(() => loadRequest(id), [id])
  // The item before stays in `data` while the next one loads: never show it under the new address.
  const request = data?.id === id ? data : undefined
  useEffect(() => setTitle(request ? id + ' ' + (request.title || 'No title') : id), [id, request])
  if (data === null && !loading) throw new Response(null, { status: 404 })

  return (
    <>
      <AppToolbar className="gap-2">
        {/* Where the list is not beside it, the way back to it. */}
        <Button size="sm" variant="link" className="px-0 @3xl:hidden" asChild><Link to={{ pathname: '/requests', search }}>Requests</Link></Button>
        <ButtonGroup>
          <Button size="icon-sm" variant="outline" aria-label="Previous" disabled={!previous} onClick={previous}><ChevronUpIcon /></Button>
          <Button size="icon-sm" variant="outline" aria-label="Next" disabled={!next} onClick={next}><ChevronDownIcon /></Button>
        </ButtonGroup>
        <AppToolbarSpacer />
        {request && (
          <>
            <Button size="sm" variant="ghost" onClick={() => startSession(requestItem(request))}><PlayIcon data-icon="inline-start" />Start</Button>
            <Tooltip>
              <TooltipTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Close request" onClick={() => close(request)}><CheckIcon /></Button></TooltipTrigger>
              <TooltipContent>Close request</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="More"><MoreHorizontalIcon /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <AttachToChatMenuItem object={requestItem(request)} />
                  <DropdownMenuItem onSelect={() => openUrl(request.url)}>Open in browser</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </AppToolbar>
      <div key={id} className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-2xl flex-col gap-6">
          {error && !request ? (
            <Alert variant="destructive">
              <AlertTitle>Could not open this request</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
              <AlertAction><Button size="sm" variant="outline" onClick={reload}>Try again</Button></AlertAction>
            </Alert>
          ) : !request ? (
            <><Skeleton className="h-6 w-2/3" /><Skeleton className="h-40 w-full" /></>
          ) : (
            <>
              <h1 className="text-base font-semibold break-words">{request.title || 'No title'}</h1>
              <div>{request.messages.map((m, i) => <MessageRow key={m.id} message={m} last={i === request.messages.length - 1} />)}</div>
            </>
          )}
        </div>
      </div>
    </>
  )
}

/** The last message is open; the ones before are a line each (who, how it starts, when) that opens on a press. */
function MessageRow({ message, last }: { message: Message; last: boolean }) {
  const [open, setOpen] = useState(last)
  return (
    <article className="border-t">
      <button type="button" aria-expanded={open} className="flex w-full items-baseline gap-3 py-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50" onClick={() => setOpen(!open)}>
        <span className={cn('truncate font-medium', open ? 'min-w-0' : 'w-32 shrink-0')}>{message.author}</span>
        {!open && <span className="min-w-0 flex-1 truncate text-muted-foreground">{message.body}</span>}
        <time dateTime={message.at} className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{when(message.at)}</time>
      </button>
      {open && <div className="pb-4 text-sm break-words whitespace-pre-wrap">{message.body}</div>}
    </article>
  )
}
```

## Someone else's HTML

A message, a newsletter, a comment stored as HTML: never `dangerouslySetInnerHTML`, its styles and its code would run in your page. A message that is only paragraphs and links shows as text, in your page's type. One with a layout of its own (colours, pictures, buttons, tables) shows at once as its writer made it, not flattened to text behind "Show original": in a frame that runs nothing and asks nothing of the network. Its background is white in both themes: its writer chose its colours for that.

```tsx
// foreign-html.tsx
import { useRef, useState } from 'react'
import { openUrl } from '@renshi/app'

/** HTML someone else wrote (a message, a newsletter): no script, no request (a remote picture tells its sender it was read). */
export function ForeignHtml({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(160)
  // A page with a colour of its own goes to the edges; bare text gets a margin.
  const margin = /background|bgcolor/i.test(html) ? 0 : 16
  const rules = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>body{margin:${margin}px;font:14px system-ui;overflow-wrap:anywhere}img{max-width:100%}</style>`
  const loaded = () => {
    const page = frame.current?.contentDocument
    if (!page) return
    setHeight(page.documentElement.scrollHeight)
    page.addEventListener('click', (e) => {
      const link = (e.target as Element).closest('a')
      if (!link) return
      e.preventDefault()
      if (/^https?:/.test(link.href)) openUrl(link.href)
    })
  }
  return <iframe ref={frame} title={title} sandbox="allow-same-origin" srcDoc={rules + html} onLoad={loaded} style={{ height }} className="w-full rounded-md border" />
}
```

Blocked pictures: when the HTML has some (`/<img[^>]+src=["']?https?:/i`), offer "Show pictures" above it, for that message only (`img-src https: data:`).
