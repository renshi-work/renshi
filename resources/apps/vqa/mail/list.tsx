import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'
import {
  AppToolbar,
  AppToolbarSpacer,
  Button,
  cn,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Skeleton,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger
} from '@renshi/ui'
import { openAppSettings, setTitle } from '@renshi/app'
import { ArrowLeftIcon, CheckIcon, CircleAlertIcon, FolderIcon, ListChecksIcon, MailOpenIcon, PenSquareIcon, SearchIcon, SparklesIcon, WifiOffIcon, XIcon, type LucideIcon } from 'lucide-react'
import { useCompose } from './compose/compose'
import { FolderSelect } from './folders'
import { copyTime, countText } from './format'
import { BOX_ICONS, ProblemAlert, Tip } from './parts'
import { MailRow } from './row'
import * as sel from './selection'
import { useMail } from './shell'
import type { ListRow } from './types'

/**
 * The list column: its toolbar (the folder select under 1152 px, All / Unread, Select, New), or "Only the selected" while
 * the selection's bar shows only those; the search, what is wrong with the server, the rows and "More". Its query is
 * the page's (`?tab=unread`, `?q=`, `?all=1`), written with a replace. The selection's bar floats over it
 * (`selection-bar.tsx`).
 */
export function ListColumn() {
  const m = useMail()
  const narrow = m.width === 'narrow'
  const [, setParams] = useSearchParams()

  useEffect(() => {
    if (!m.thread && m.placeName) setTitle(m.placeName)
  }, [m.thread, m.placeName])

  // The row J / K reached, or the one opened, stays in sight.
  const shown = m.thread ?? m.focus
  useEffect(() => {
    if (shown) document.querySelector(`[data-thread="${CSS.escape(shown)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [shown])

  // A click opens; ⇧ with it selects or clears the range from the anchor; ⌘ (Ctrl), or once one is ticked, toggles.
  const order = m.rows.map((r) => r.thread)
  const tick = (row: ListRow, e: MouseEvent) => m.setSelection(e.shiftKey ? sel.rangeTo(m.selection, order, row.thread) : sel.toggle(m.selection, row.thread))
  const press = (row: ListRow, e: MouseEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey || m.selecting) {
      tick(row, e)
      return
    }
    m.setFocus(row.thread)
    m.open(row.thread)
  }

  const setList = (change: (p: URLSearchParams) => void) =>
    setParams(
      (p) => {
        change(p)
        return p
      },
      { replace: true }
    )

  return (
    <section aria-label="Conversations" className={cn('flex min-h-0 min-w-0 flex-col', narrow ? 'flex-1' : 'w-88 shrink-0 border-r')}>
      {m.onlySelected ? <OnlyToolbar /> : <ListToolbar setList={setList} />}
      <SearchBox setList={setList} />
      <ListBody press={press} tick={tick} setList={setList} />
    </section>
  )
}

type SetList = (change: (p: URLSearchParams) => void) => void

function ListToolbar({ setList }: { setList: SetList }) {
  const m = useMail()
  const compose = useCompose()
  const folded = m.width !== 'wide'
  return (
    <AppToolbar className={cn('gap-2.5 pr-2', folded ? 'pl-2' : 'pl-4')}>
      {folded && <FolderSelect />}
      <Tabs value={m.unreadTab ? 'unread' : 'all'} onValueChange={(v) => setList((p) => (v === 'unread' ? p.set('tab', 'unread') : p.delete('tab')))} className="self-stretch">
        <TabsList variant="line" className="h-full">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unread">Unread</TabsTrigger>
        </TabsList>
      </Tabs>
      <AppToolbarSpacer />
      <div className="flex items-center gap-1">
        <Tip label="Select" keys="X">
          <Button
            size="icon-sm"
            variant={m.selecting ? 'secondary' : 'ghost'}
            aria-label="Select"
            aria-pressed={m.selecting}
            onClick={() => (m.selecting ? m.clearSelection() : m.setSelecting(true))}
          >
            <ListChecksIcon />
          </Button>
        </Tip>
        {folded && (
          <Tip label="New message" keys="C">
            <Button size="sm" variant="outline" onClick={() => compose.newMessage()}>
              <PenSquareIcon data-icon="inline-start" />
              New
            </Button>
          </Tip>
        )}
      </div>
    </AppToolbar>
  )
}

/** "Show only selected": the ticked rows alone, one unticked since staying dimmed until Show all. */
function OnlyToolbar() {
  const m = useMail()
  return (
    <AppToolbar className="gap-2 bg-muted pr-2 pl-4">
      <ListChecksIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate text-sm font-medium">Only the selected</span>
      <AppToolbarSpacer />
      <Button size="sm" variant="outline" onClick={() => m.setOnlySelected(false)}>
        Show all
      </Button>
    </AppToolbar>
  )
}

/**
 * Over the list of a set the agent handed over (`/set/:set`, built with M4's page): "From the agent: 8 conversations",
 * as of when, and the way back to the Inbox.
 */
export function AgentSetBar({ count, at, onBack, back = 'Inbox' }: { count: number; at?: string; onBack: () => void; back?: string }) {
  return (
    <div className="flex min-h-10 shrink-0 items-center gap-2 border-b bg-accent pr-2 pl-3">
      <SparklesIcon className="size-4 shrink-0 text-agent-text" />
      <span className="text-2sm font-semibold whitespace-nowrap">From the agent: {count === 1 ? '1 conversation' : `${countText(count)} conversations`}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground-strong">{at && `as of ${at}`}</span>
      <Button size="sm" variant="outline" onClick={onBack}>
        <ArrowLeftIcon data-icon="inline-start" />
        Back to {back}
      </Button>
    </div>
  )
}

/** "Search Inbox": typed into its own state, the query following with a replace; one press clears. */
function SearchBox({ setList }: { setList: SetList }) {
  const m = useMail()
  const location = useLocation()
  const navigationType = useNavigationType()
  const [text, setText] = useState(m.list.q)
  // A page reached by Back / Forward / a link brings its own search; our own replaces already match it.
  useEffect(() => {
    if (navigationType !== 'REPLACE') setText(m.list.q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])
  const write = (q: string) => {
    setText(q)
    setList((p) => {
      if (q) p.set('q', q)
      else {
        p.delete('q')
        p.delete('all')
      }
    })
  }
  return (
    <div className="shrink-0 border-b p-2">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          id="mail-search"
          aria-label="Search"
          placeholder={`Search ${m.everywhere ? 'all folders' : m.several && m.place.account === undefined && 'box' in m.place && m.place.box === 'inbox' ? 'all mailboxes' : m.placeName || 'mail'}`}
          value={text}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (text) write('')
              else (e.target as HTMLInputElement).blur()
            }
          }}
        />
        {text && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => write('')}>
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
    </div>
  )
}

/** A note over the rows, one line: offline, a search's count. */
function Note({ icon: Icon, children, action }: { icon?: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="flex min-h-8 shrink-0 items-center gap-2 border-b py-1.5 pr-2 pl-4 text-xs text-muted-foreground">
      {Icon && <Icon className="size-3.5 shrink-0" />}
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  )
}

function SkeletonRow() {
  return (
    <div aria-hidden className="flex flex-col gap-2 border-b py-3 pr-4 pl-7">
      <Skeleton className="h-3.5 w-5/12" />
      <Skeleton className="h-3.5 w-10/12" />
      <Skeleton className="h-2.5 w-8/12" />
    </div>
  )
}

function Nothing({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
      </EmptyHeader>
      {children && <EmptyContent className="flex-row justify-center gap-2">{children}</EmptyContent>}
    </Empty>
  )
}

function ListBody({ press, tick, setList }: { press: (row: ListRow, e: MouseEvent) => void; tick: (row: ListRow, e: MouseEvent) => void; setList: SetList }) {
  const m = useMail()
  const { list, rows, problem, folders } = m
  const [loadingMore, setLoadingMore] = useState(false)
  const copy = folders?.syncedAt ? ` This is the copy from ${copyTime(folders.syncedAt)}.` : ''
  const first = !!folders?.first
  const searching = !!list.q.trim()
  const where = m.everywhere ? 'all folders' : m.scope
  const allFolders = (on: boolean) => setList((p) => (on ? p.set('all', '1') : p.delete('all')))
  // With several mailboxes, a problem says whose: "Work: Password refused".
  const whose = m.several && problem?.account ? m.labelOf(problem.account) : undefined
  const problemText = problem && (whose ? `${whose}: ${problem.text}` : problem.text)

  const notes: ReactNode[] = []
  if (problem?.kind === 'password') {
    notes.push(
      <div key="password" className="shrink-0 border-b p-2">
        <ProblemAlert
          title={problemText}
          description={copy.trim() || undefined}
          action={
            <Button size="sm" variant="outline" onClick={() => openAppSettings()}>
              Change key
            </Button>
          }
        />
      </div>
    )
  } else if (problem && rows.length) {
    notes.push(
      <Note
        key="problem"
        icon={problem.kind === 'offline' ? WifiOffIcon : CircleAlertIcon}
        action={
          problem.kind === 'server' && (
            <Button size="xs" variant="ghost" onClick={() => void m.sync()}>
              Try again
            </Button>
          )
        }
      >
        {problem.kind === 'offline' ? `${whose ? `${whose}: offline` : 'Offline'}.${copy}` : `${problemText?.replace(/\.$/, '')}.${copy}`}
      </Note>
    )
  }
  if (searching) {
    notes.push(
      <Note
        key="search"
        action={
          <Button size="xs" variant="ghost" onClick={() => allFolders(!m.everywhere)}>
            {m.everywhere ? `${m.placeName} only` : 'Search all folders'}
          </Button>
        }
      >
        <span className="flex items-center gap-2">
          {m.matches !== undefined ? countText(m.matches) : `${rows.length}${list.page?.more ? '+' : ''}`} in {where}
          {list.searching && <Spinner className="size-3" />}
        </span>
      </Note>
    )
  }

  let body: ReactNode
  if (list.error || (problem && problem.kind !== 'password' && !rows.length && (first || !list.page))) {
    body = (
      <div className="p-2">
        <ProblemAlert
          title={`Could not load ${m.placeName || 'the list'}`}
          description={list.error ?? problemText}
          action={
            <Button size="sm" variant="outline" onClick={() => void m.sync()}>
              Try again
            </Button>
          }
        />
      </div>
    )
  } else if (list.loading) {
    body = Array.from({ length: 7 }, (_, i) => <SkeletonRow key={i} />)
  } else if (!rows.length && !first) {
    body = searching ? (
      <Nothing icon={SearchIcon} title="No match">
        <Button size="sm" variant="outline" onClick={() =>
            setList((p) => {
              p.delete('q')
              p.delete('all')
            })
          }>
          Clear search
        </Button>
        {!m.everywhere && (
          <Button size="sm" variant="outline" onClick={() => allFolders(true)}>
            Search all folders
          </Button>
        )}
      </Nothing>
    ) : m.unreadTab ? (
      <Nothing icon={MailOpenIcon} title="All read" />
    ) : 'box' in m.place && m.place.box === 'inbox' ? (
      <Nothing icon={CheckIcon} title="All done" />
    ) : (
      <Nothing icon={'box' in m.place ? BOX_ICONS[m.place.box] : FolderIcon} title={`Nothing in ${m.placeName}`} />
    )
  } else {
    body = (
      <>
        {rows.map((row) => (
          <MailRow key={row.thread} row={row} onPress={press} onTick={tick} />
        ))}
        {first && (
          <>
            <SkeletonRow />
            <SkeletonRow />
          </>
        )}
        {!first && list.page?.more && (
          <div className="p-2">
            <Button
              variant="ghost"
              className="w-full"
              disabled={loadingMore}
              onClick={() => {
                setLoadingMore(true)
                m.more()
                  .catch(() => undefined)
                  .finally(() => setLoadingMore(false))
              }}
            >
              {loadingMore && <Spinner data-icon="inline-start" />}
              More
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      {notes}
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', m.count > 0 && 'pb-32')}>{body}</div>
      {first && !problem && (
        <div role="status" className="flex h-9 shrink-0 items-center gap-2 border-t px-4 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          Getting your mail
        </div>
      )}
    </>
  )
}
