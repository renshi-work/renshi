import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'
import {
  AppToolbar,
  AppToolbarSpacer,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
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
import { AttachToChatButton, attachToChat, openAppSettings, setTitle, useCommands, useQuery } from '@renshi/app'
import {
  ArchiveIcon,
  CheckIcon,
  CircleAlertIcon,
  FolderIcon,
  FolderInputIcon,
  InboxIcon,
  ListChecksIcon,
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  PenSquareIcon,
  SearchIcon,
  StarIcon,
  Trash2Icon,
  WifiOffIcon,
  XIcon,
  type LucideIcon
} from 'lucide-react'
import { mail } from './calls'
import { useCompose } from './compose/compose'
import { FolderSelect } from './folders'
import { copyTime } from './format'
import { selectionItem } from './items'
import { BOX_ICONS, ForGoodDialog, MoveMenu, ProblemAlert, Tip } from './parts'
import { MailRow } from './row'
import { useMail } from './shell'
import type { Action, ListRow } from './types'

/**
 * The list column: its toolbar (the folder select under 1152 px, All / Unread, Select, New) or the selection's bar, the
 * search, what is wrong with the server, the rows and "More". Its query is the page's (`?tab=unread`, `?q=`, `?all=1`),
 * written with a replace.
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

  // A click opens; ⌘ (Ctrl) or ⇧ with it, or select mode, selects.
  const anchor = useRef<string>(undefined)
  const press = (row: ListRow, e: MouseEvent) => {
    if (e.shiftKey && anchor.current) {
      const ids = m.rows.map((r) => r.thread)
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(row.thread)].sort((x, y) => x - y)
      if (a >= 0) {
        m.setSelection([...new Set([...m.selection, ...ids.slice(a, b + 1)])])
        return
      }
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey || m.selecting) {
      anchor.current = row.thread
      m.setSelection(m.selection.includes(row.thread) ? m.selection.filter((t) => t !== row.thread) : [...m.selection, row.thread])
      return
    }
    anchor.current = row.thread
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
      {m.selection.length ? <SelectionBar /> : <ListToolbar setList={setList} />}
      <SearchBox setList={setList} />
      <ListBody press={press} setList={setList} />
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
            onClick={() => {
              m.setSelecting(!m.selecting)
              if (m.selecting) m.setSelection([])
            }}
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

/** What a selection can have done to it, shared by its bar and the pane beside the list. */
export function useSelection() {
  const m = useMail()
  const rows = m.rows.filter((r) => m.selection.includes(r.thread))
  const trash = 'box' in m.place && m.place.box === 'trash'
  const spam = 'box' in m.place && m.place.box === 'spam'
  const key = m.selection.join(',')
  // The agent gets each conversation's messages; past ten, their rows' words (each would fetch its bodies).
  const texts = useQuery(
    () => (m.selection.length <= 10 ? Promise.all(m.selection.map((t) => mail.conversationText(t, m.place).catch(() => undefined))) : Promise.resolve([])),
    [key, JSON.stringify(m.place)]
  )
  const done = () => {
    m.setSelection([])
    m.setSelecting(false)
  }
  const act = (action: Action) => {
    const threads = m.selection
    if (action.kind !== 'read' && action.kind !== 'star') done()
    void m.act(threads, action)
  }
  const item = selectionItem(rows, rows.map((r) => texts.data?.[m.selection.indexOf(r.thread)]), m.placeName, m.pathOf())
  const unread = rows.some((r) => r.unread)
  const starred = rows.length > 0 && rows.every((r) => r.starred)
  return { m, rows, trash, spam, act, done, item, unread, starred, count: m.selection.length }
}

/** The selection's bar, in the toolbar's place: "3 selected", Archive, Delete, Move to, Mark as read, ⋯. */
function SelectionBar() {
  const s = useSelection()
  const { m } = s
  const narrow = m.width === 'narrow'
  const [moving, setMoving] = useState(false)
  const [forGood, setForGood] = useState(false)
  const remove = () => (s.trash ? setForGood(true) : s.act({ kind: 'delete' }))

  useCommands([
    {
      title: s.count === 1 ? '1 conversation' : `${s.count} conversations`,
      commands: [
        ...(s.trash
          ? [{ id: 'inbox', label: 'Move to Inbox', icon: 'inbox', run: () => s.act({ kind: 'inbox' }) }]
          : [{ id: 'archive', label: 'Archive', icon: 'archive', keys: 'e', run: () => s.act({ kind: 'archive' }) }]),
        { id: 'delete', label: s.trash ? 'Delete for good' : 'Delete', icon: 'trash-2', keys: '#', run: remove },
        { id: 'move', label: 'Move to…', icon: 'folder-input', keys: 'v', run: () => setMoving(true) },
        { id: 'attach', label: 'Attach to chat…', icon: 'paperclip', run: () => attachToChat(s.item) },
        { id: 'read', label: 'Mark as read', icon: 'mail-open', keys: 'shift+i', run: () => s.act({ kind: 'read', read: true }) },
        { id: 'unread', label: 'Mark as unread', icon: 'mail', keys: 'shift+u', run: () => s.act({ kind: 'read', read: false }) },
        { id: 'star', label: s.starred ? 'Remove star' : 'Star', icon: 'star', keys: 's', run: () => s.act({ kind: 'star', star: !s.starred }) },
        s.spam
          ? { id: 'not-spam', label: 'Not spam', icon: 'inbox', run: () => s.act({ kind: 'notSpam' }) }
          : { id: 'spam', label: 'Report spam', icon: 'circle-alert', keys: '!', run: () => s.act({ kind: 'spam' }) },
        { id: 'clear-selection', label: 'Clear selection', icon: 'x', keys: 'esc', run: s.done }
      ]
    }
  ])

  return (
    <div className={cn('flex h-10 shrink-0 items-center border-b bg-muted pr-2 pl-1.5', narrow ? 'gap-0.5' : 'gap-1')}>
      <Tip label="Clear selection" keys="Esc">
        <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={s.done}>
          <XIcon />
        </Button>
      </Tip>
      <span className="pr-2 text-sm font-medium whitespace-nowrap">{s.count} selected</span>
      <span className="flex-1" />
      {s.trash ? (
        <Tip label="Move to Inbox">
          <Button size={narrow ? 'icon-sm' : 'sm'} variant="outline" aria-label="Move to Inbox" onClick={() => s.act({ kind: 'inbox' })}>
            <InboxIcon data-icon={narrow ? undefined : 'inline-start'} />
            {!narrow && 'Move to Inbox'}
          </Button>
        </Tip>
      ) : (
        <Tip label="Archive" keys="E">
          <Button size={narrow ? 'icon-sm' : 'sm'} variant="outline" aria-label="Archive" onClick={() => s.act({ kind: 'archive' })}>
            <ArchiveIcon data-icon={narrow ? undefined : 'inline-start'} />
            {!narrow && 'Archive'}
          </Button>
        </Tip>
      )}
      <Tip label={s.trash ? 'Delete for good' : 'Delete'} keys="#">
        <Button size="icon-sm" variant="ghost" aria-label={s.trash ? 'Delete for good' : 'Delete'} onClick={remove}>
          <Trash2Icon />
        </Button>
      </Tip>
      <MoveMenu open={moving} onOpenChange={setMoving} onMove={s.act} align="end">
        <Button size="icon-sm" variant="ghost" aria-label="Move to">
          <FolderInputIcon />
        </Button>
      </MoveMenu>
      <Tip label="Mark as read" keys="⇧ I">
        <Button size="icon-sm" variant="ghost" aria-label="Mark as read" onClick={() => s.act({ kind: 'read', read: true })}>
          <MailOpenIcon />
        </Button>
      </Tip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-58">
          <DropdownMenuItem onSelect={() => s.act({ kind: 'read', read: false })}>
            <MailIcon />
            Mark as unread
            <DropdownMenuShortcut>⇧U</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => s.act({ kind: 'star', star: !s.starred })}>
            <StarIcon />
            {s.starred ? 'Remove star' : 'Star'}
            <DropdownMenuShortcut>S</DropdownMenuShortcut>
          </DropdownMenuItem>
          {s.spam ? (
            <DropdownMenuItem onSelect={() => s.act({ kind: 'notSpam' })}>
              <InboxIcon />
              Not spam
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => s.act({ kind: 'spam' })}>
              <CircleAlertIcon />
              Report spam
              <DropdownMenuShortcut>!</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => m.setSelection(m.rows.map((r) => r.thread))}>
            <ListChecksIcon />
            Select all {m.rows.length}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ForGoodDialog open={forGood} onOpenChange={setForGood} what={s.count === 1 ? 'this conversation' : `${s.count} conversations`} onConfirm={() => s.act({ kind: 'deleteForGood' })} />
    </div>
  )
}

/** Beside the list, while several are selected: how many, and what to do with them (`Selected`). */
export function SelectionPane() {
  const s = useSelection()
  const [moving, setMoving] = useState(false)
  const [forGood, setForGood] = useState(false)
  return (
    <section aria-label="Selection" className="flex min-w-0 flex-1 flex-col items-center justify-center">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListChecksIcon />
          </EmptyMedia>
          <EmptyTitle>{s.count === 1 ? '1 conversation selected' : `${s.count} conversations selected`}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center gap-2">
          {s.trash ? (
            <Button variant="outline" onClick={() => s.act({ kind: 'inbox' })}>
              <InboxIcon data-icon="inline-start" />
              Move to Inbox
            </Button>
          ) : (
            <Button variant="outline" onClick={() => s.act({ kind: 'archive' })}>
              <ArchiveIcon data-icon="inline-start" />
              Archive
            </Button>
          )}
          <Button variant="outline" onClick={() => (s.trash ? setForGood(true) : s.act({ kind: 'delete' }))}>
            <Trash2Icon data-icon="inline-start" />
            {s.trash ? 'Delete for good' : 'Delete'}
          </Button>
          <MoveMenu open={moving} onOpenChange={setMoving} onMove={s.act}>
            <Button variant="outline">
              <FolderInputIcon data-icon="inline-start" />
              Move to
            </Button>
          </MoveMenu>
          <AttachToChatButton item={s.item} variant="outline" size="default" />
        </EmptyContent>
      </Empty>
      <ForGoodDialog open={forGood} onOpenChange={setForGood} what={s.count === 1 ? 'this conversation' : `${s.count} conversations`} onConfirm={() => s.act({ kind: 'deleteForGood' })} />
    </section>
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
          placeholder={`Search ${m.everywhere ? 'all folders' : m.placeName || 'mail'}`}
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

function ListBody({ press, setList }: { press: (row: ListRow, e: MouseEvent) => void; setList: SetList }) {
  const m = useMail()
  const { list, rows, problem, folders } = m
  const [loadingMore, setLoadingMore] = useState(false)
  const copy = folders?.syncedAt ? ` This is the copy from ${copyTime(folders.syncedAt)}.` : ''
  const first = !!folders?.first
  const searching = !!list.q.trim()
  const where = m.everywhere ? 'all folders' : m.placeName
  const allFolders = (on: boolean) => setList((p) => (on ? p.set('all', '1') : p.delete('all')))

  const notes: ReactNode[] = []
  if (problem?.kind === 'password') {
    notes.push(
      <div key="password" className="shrink-0 border-b p-2">
        <ProblemAlert
          title={problem.text}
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
        {problem.kind === 'offline' ? `Offline.${copy}` : `${problem.text.replace(/\.$/, '')}.${copy}`}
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
          {rows.length}
          {list.page?.more ? '+' : ''} in {where}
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
          description={list.error ?? problem?.text}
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
          <MailRow key={row.thread} row={row} onPress={press} />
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
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{body}</div>
      {first && !problem && (
        <div role="status" className="flex h-9 shrink-0 items-center gap-2 border-t px-4 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          Getting your mail
        </div>
      )}
    </>
  )
}
