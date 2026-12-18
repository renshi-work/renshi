import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, toast } from '@renshi/ui'
import { openAccountDialog, setCount, useAccounts, useData, useEmbedded, useQuery, useScreenContext, useSessions } from '@renshi/app'
import { InboxIcon, PlusIcon } from 'lucide-react'
import type { ScreenContext } from '@renshi/app-sdk'
import { useReads } from './agent/tools'
import { mail } from './calls'
import { ComposeDock, ComposeProvider } from './compose/compose'
import { FolderNav } from './folders'
import { accountViewsOf, actionVerb, countText, placeFromParams, scopeOf } from './format'
import { conversationItem, setItem, type Item } from './items'
import { MailCommands } from './keys'
import { ListColumn } from './list'
import { SelectionBar } from './selection-bar'
import * as sel from './selection'
import {
  BOX_NAMES,
  conversationPath,
  mailboxLabel,
  placePath,
  type AccountId,
  type AccountView,
  type Action,
  type Conversation,
  type Folders,
  type ListPage,
  type ListQuery,
  type ListRow,
  type MailSelection,
  type Place,
  type Problem
} from './types'

/**
 * The layout of every list and conversation page: the folders (from 1152 px), the list, the open conversation, the
 * selection's bar floating over both, and the messages being written docked at the bottom right. It holds what they
 * share: the mailboxes, where the user is, the list with the actions done on it before the server answers, the
 * selection, what is on screen for the agent (`useScreenContext`), the server's news.
 */

/** How wide Mail is: wide shows the folders column, medium the list beside the conversation, narrow one at a time. */
export type Width = 'wide' | 'medium' | 'narrow'
export const WIDE = 1152
export const MEDIUM = 720

/**
 * server.ts's `folders`, of one mailbox, or of every one (no account: All inboxes' counts). Typed here until server.ts
 * takes the account (M1).
 */
export const foldersOf = mail.folders as (account?: AccountId) => Promise<Folders>

export interface ListState {
  page?: ListPage
  error?: string
  loading: boolean
  /** A search's words, and whether the server's answer is in. */
  q: string
  searching: boolean
}

export interface Mail {
  place: Place
  /** "Inbox", "All inboxes", or the folder's name. */
  placeName: string
  /** Where the list looks, with its mailbox when there are several: "Inbox · sam@harbourline.example". */
  scope: string
  /** The installation's mailboxes, the first first; one for a v1 Mail. */
  accounts: AccountView[]
  /** Several mailboxes: the sidebar lists them, rows show their initial, the conversation names its mailbox. */
  several: boolean
  /** A mailbox by its id (absent: the first). */
  accountOf: (id?: AccountId) => AccountView | undefined
  /** A mailbox as the pages name it: its name in Mail, else its address. */
  labelOf: (id?: AccountId) => string | undefined
  /** The open conversation, by its id. */
  thread?: string
  unreadTab: boolean
  /** Search every folder (the search's "All folders"). */
  everywhere: boolean
  /** The place's mailbox's folders (every mailbox's counts in All inboxes). */
  folders?: Folders
  /** Each mailbox's folders, with several (the sidebar). */
  mailboxFolders: Partial<Record<AccountId, Folders>>
  /** Why the folders could not be read (the sidebar says it, with Try again). */
  foldersError?: string
  /** Reads the folders again (after a sync). */
  reloadFolders: () => void
  /** The rows on screen: the list with the actions taken and not yet answered (only the selected, while shown so). */
  rows: ListRow[]
  list: ListState
  /** What the list shows, as the server's calls take it (`matchCount`, `bulk`). */
  query: ListQuery
  /** How many conversations the list's query matches on the server, once asked (a search, a selection). */
  matches?: number
  /** The server was not reached at the last try: the copy stays on screen. */
  problem: Problem | null
  /** Asks the server for news now (the list's "Try again", Reload). */
  sync: () => Promise<void>
  /** Archive, delete, move, read, star…: shown at once, then done on the server, with Undo in a toast. */
  act: (threads: string[], action: Action, options?: { quiet?: boolean }) => Promise<boolean>
  /** The same on the whole selection: its threads, or every match on the server 500 at a time (`bulk`). */
  actOnSelection: (action: Action) => void
  selection: MailSelection
  setSelection: (selection: MailSelection) => void
  /** How many are ticked (all of them), and the loaded rows that are. */
  count: number
  selected: string[]
  isSelected: (thread: string) => boolean
  /** Select mode (the Select button): rows show their check boxes without one ticked. */
  selecting: boolean
  setSelecting: (on: boolean) => void
  /** "Show only selected": the rows ticked when it was pressed; one unticked since stays, dimmed. */
  onlySelected: boolean
  setOnlySelected: (on: boolean) => void
  /** Clears the selection and leaves "Show only selected". */
  clearSelection: () => void
  /** The selection as a chat gets it. */
  selectionItem: () => Item
  width: Width
  /** The path of a conversation from here, and of the list itself (with its tab and search). */
  pathOf: (thread?: string) => string
  open: (thread?: string, options?: { replace?: boolean }) => void
  /** The Renshi sessions on each conversation. */
  sessionsOf: (thread: string) => { id: string; title: string; status: string; unread: boolean; project?: string }[]
  embedded: boolean
  /** The row J / K moved to while no conversation is open (Enter opens it). */
  focus?: string
  setFocus: (thread: string | undefined) => void
  /** Undo of the last action that has one (Z). */
  undoLast?: () => void
  /** Older conversations: the list shows more of the copy, and asks the server for older ones. */
  more: () => Promise<void>
  /** The open conversation, once loaded (what is on screen for the agent). */
  setShown: (conversation: Conversation | undefined) => void
}

const MailContext = createContext<Mail | null>(null)

export function useMail(): Mail {
  const found = useContext(MailContext)
  if (!found) throw new Error('useMail outside MailShell')
  return found
}

/** What each action hides from the list, or changes in its rows, until the list loads again. */
function applies(action: Action, place: Place): { hide: boolean; patch?: Partial<ListRow> } {
  switch (action.kind) {
    case 'read':
      return { hide: false, patch: { unread: !action.read } }
    case 'star':
      return { hide: 'box' in place && place.box === 'starred' && !action.star, patch: { starred: action.star } }
    case 'notSpam':
    case 'inbox':
      return { hide: !('box' in place && place.box === 'inbox') }
    case 'label':
      // A copy in that folder: the conversation stays where it is.
      return { hide: false }
    default:
      return { hide: true }
  }
}

/** The installation's mailboxes: server.ts's view of them, else Renshi's accounts alone; followed as they change. */
export function useMailboxes(): AccountView[] {
  return useMailboxList().accounts
}

/**
 * `useMailboxes`, a way to read them again (Settings' Try again, after a sync, a colour changed), and whether they are
 * still being read with none known yet (Settings' skeleton rows, rather than "No mailbox yet").
 */
export function useMailboxList(): { accounts: AccountView[]; reload: () => void; loading: boolean } {
  const infos = useAccounts()
  const key = JSON.stringify(infos.map((a) => [a.id, a.state, a.label, a.line]))
  const reads = useReads()
  const views = useData(() => reads.mailboxes(), [key])
  const fallback = useMemo(() => accountViewsOf(infos), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const accounts = views.data && views.data.length ? views.data : fallback
  return { accounts, reload: views.reload, loading: !accounts.length && views.data === undefined && !views.error }
}

/** The mailboxes' pages, or, with no mailbox (the last one removed), one Add mailbox: nothing to get or show. */
export function MailShell() {
  const { accounts, loading } = useMailboxList()
  if (!loading && !accounts.length) return <NoMailboxYet />
  return <MailPlaces />
}

function NoMailboxYet() {
  return (
    <div className="flex h-full min-h-0 w-full items-center justify-center p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No mailbox yet</EmptyTitle>
          <EmptyDescription>Add your email address and its password. Mail finds the servers, then gets your mail.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void openAccountDialog()}>
            <PlusIcon data-icon="inline-start" />
            Add mailbox
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  )
}

function MailPlaces() {
  const params = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const embedded = useEmbedded()
  const place: Place = useMemo(() => placeFromParams(params), [params.account, params.folder, params.box]) // eslint-disable-line react-hooks/exhaustive-deps
  const placeKey = JSON.stringify(place)
  const thread = params.thread
  const unreadTab = search.get('tab') === 'unread'
  const q = search.get('q') ?? ''
  const everywhere = search.get('all') === '1'

  // Width: the page's own, as Renshi's place for it changes (a sidebar view, a session's pane, full screen).
  const root = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState<Width>('wide')
  useEffect(() => {
    const el = root.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      setWidth(w >= WIDE ? 'wide' : w >= MEDIUM ? 'medium' : 'narrow')
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const accounts = useMailboxes()
  const several = accounts.length > 1
  const accountsKey = accounts.map((a) => a.id).join(',')
  const accountOf = useCallback((id?: AccountId) => accounts.find((a) => a.id === (id ?? accounts[0]?.id)), [accounts])
  const labelOf = useCallback(
    (id?: AccountId) => {
      const a = accountOf(id)
      return a && (mailboxLabel(a) || undefined)
    },
    [accountOf]
  )

  // Every mailbox's counts (one mailbox: v1's call), then each one's folders when there are several.
  const top = useData(() => mail.folders(), [])
  const each = useData(() => (several ? Promise.all(accounts.map((a) => foldersOf(a.id).catch(() => undefined))) : Promise.resolve([])), [accountsKey, several])
  const mailboxFolders = useMemo(() => {
    const out: Partial<Record<AccountId, Folders>> = {}
    accounts.forEach((a, i) => {
      const f = several ? each.data?.[i] : top.data
      if (f) out[a.id] = f
    })
    return out
  }, [accounts, several, each.data, top.data])
  const folders = place.account !== undefined && several ? mailboxFolders[place.account] : top.data

  // The local copy, at once; the server's news rewrites it and this reads again.
  const [limit, setLimit] = useState(200)
  useEffect(() => setLimit(200), [placeKey])
  const listed = useData(() => mail.list(place, { unread: unreadTab, q, limit }), [placeKey, unreadTab, q, limit])
  // A search also asks the server, whose answer replaces the copy's.
  const [debounced, setDebounced] = useState(q)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q), 300)
    return () => clearTimeout(timer)
  }, [q])
  const searched = useQuery(() => (debounced.trim() ? mail.search(place, debounced, everywhere) : Promise.resolve(undefined)), [placeKey, debounced, everywhere])

  const [problem, setProblem] = useState<Problem | null>(null)
  const sync = useCallback(async () => {
    setProblem(await mail.sync(place).catch((err: unknown) => ({ kind: 'server' as const, text: err instanceof Error ? err.message : String(err) })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey])
  useEffect(() => {
    void sync()
    const timer = setInterval(() => void sync(), 60_000)
    return () => clearInterval(timer)
  }, [sync])

  // Actions not yet answered, newest last: a hidden row stays hidden until the list no longer has it.
  const [pending, setPending] = useState<{ id: number; threads: string[] | 'all'; except?: string[]; hide: boolean; patch?: Partial<ListRow> }[]>([])
  const searchedPage = debounced.trim() && debounced === q ? searched.data : undefined
  const page = searchedPage ?? listed.data
  const touched = useCallback((p: (typeof pending)[number], t: string) => (p.threads === 'all' ? !p.except?.includes(t) : p.threads.includes(t)), [])
  const listRows = useMemo(() => {
    let out = page?.rows ?? []
    for (const p of pending) {
      if (p.hide) out = out.filter((r) => !touched(p, r.thread))
      else if (p.patch) out = out.map((r) => (touched(p, r.thread) ? { ...r, ...p.patch } : r))
    }
    return out
  }, [page, pending, touched])

  // The selection, and "Show only selected" (the rows ticked when it was pressed).
  const [selection, setSelection] = useState<MailSelection>(sel.NONE)
  const [selecting, setSelecting] = useState(false)
  const [only, setOnly] = useState<ListRow[] | null>(null)
  const queryKey = JSON.stringify([unreadTab, q, everywhere])
  // A selection holds for the list it was made in: another place, tab or search clears it, so E, # or V never act on
  // rows no longer shown.
  useEffect(() => {
    setSelection(sel.NONE)
    setSelecting(false)
    setOnly(null)
  }, [placeKey, queryKey])
  const rows = useMemo(() => {
    if (!only) return listRows
    const now = new Map(listRows.map((r) => [r.thread, r]))
    const hidden = (t: string) => pending.some((p) => p.hide && touched(p, t))
    return only.filter((r) => !hidden(r.thread)).map((r) => now.get(r.thread) ?? r)
  }, [only, listRows, pending, touched])
  const order = useMemo(() => listRows.map((r) => r.thread), [listRows])
  const count = sel.selectedCount(selection)
  const selected = useMemo(() => sel.idsOf(selection, order), [selection, order])
  const isSelected = useCallback((t: string) => sel.isSelected(selection, t), [selection])

  const query: ListQuery = useMemo(() => ({ place, ...(unreadTab && { unread: true }), ...(q.trim() && { q: q.trim() }), ...(everywhere && { everywhere: true }) }), [placeKey, queryKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // How many match on the server (UID SEARCH, nothing fetched): asked for a search, and in "Select all that match",
  // never for rows ticked one by one.
  const wantMatches = !!debounced.trim() || selection.mode === 'all'
  const matched = useQuery(() => (wantMatches ? Promise.resolve(mail.matchCount(query)) : Promise.resolve(undefined)), [placeKey, queryKey, debounced, wantMatches])
  const matches = typeof matched.data === 'number' ? matched.data : undefined
  // "Select all" counted the loaded rows until the server's count came.
  useEffect(() => {
    if (matches !== undefined) setSelection((s) => (s.mode === 'all' && s.count !== matches ? { ...s, count: matches } : s))
  }, [matches])

  const pathOf = useCallback(
    (t?: string) => {
      const base = t ? conversationPath(place, t) : placePath(place)
      const params = new URLSearchParams()
      if (unreadTab) params.set('tab', 'unread')
      if (q) params.set('q', q)
      if (everywhere) params.set('all', '1')
      const text = params.toString()
      return text ? `${base}?${text}` : base
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placeKey, queryKey]
  )
  const open = useCallback((t?: string, { replace = false } = {}) => navigate(pathOf(t), { replace }), [navigate, pathOf])

  const [focus, setFocus] = useState<string>()
  const [lastUndo, setLastUndo] = useState<string>()
  const undoWith = useCallback(
    (token: string) => {
      setLastUndo((was) => (was === token ? undefined : was))
      mail.undo(token).then(
        () => void sync(),
        (err: unknown) => toast.error(err instanceof Error ? err.message : String(err))
      )
    },
    [sync]
  )
  const more = useCallback(async () => {
    setLimit((n) => n + 200)
    await mail.more(place)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey])

  const counter = useRef(0)
  const act = useCallback(
    async (threads: string[], action: Action, { quiet = false } = {}) => {
      const id = ++counter.current
      const { hide, patch } = applies(action, place)
      setPending((p) => [...p, { id, threads, hide, patch }])
      const drop = () => setPending((p) => p.filter((x) => x.id !== id))
      try {
        const done = await mail.act(place, threads, action)
        if (done.undo && !quiet) setLastUndo(done.undo)
        if (!quiet) {
          toast(done.said, {
            ...(done.undo && {
              action: {
                label: 'Undo',
                onClick: () => undoWith(done.undo!)
              }
            })
          })
        }
        // Kept until the list read again without them (or with the change).
        setTimeout(drop, 4000)
        return true
      } catch (err) {
        drop()
        const what = action.kind === 'archive' ? 'archive it' : action.kind === 'delete' ? 'move it to Trash' : action.kind === 'move' ? 'move it' : action.kind === 'label' ? 'add it to the folder' : 'do it'
        toast.error(`The server did not ${what}. It is back in the list.`, {
          description: err instanceof Error ? err.message : String(err),
          action: { label: 'Try again', onClick: () => void act(threads, action, { quiet }) }
        })
        return false
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placeKey, sync, undoWith]
  )

  /** Every match but `except`, on the server 500 a call: its progress in a toast, then one Undo for the run. */
  const bulk = useCallback(
    async (q: ListQuery, except: string[], action: Action) => {
      const id = ++counter.current
      const { hide, patch } = applies(action, place)
      setPending((p) => [...p, { id, threads: 'all', except, hide, patch }])
      const drop = () => setPending((p) => p.filter((x) => x.id !== id))
      const folderName = action.kind === 'move' || action.kind === 'label' ? folders?.own.find((f) => f.path === action.folder)?.name : undefined
      const verb = actionVerb(action, folderName)
      const shown = toast.loading(`${verb}…`)
      try {
        let cursor: string | undefined
        let step
        do {
          step = await mail.bulk(q, except, action, cursor)
          cursor = step.cursor
          if (cursor) toast.loading(`${verb}: ${countText(step.done)} of ${countText(step.total)}`, { id: shown })
        } while (cursor)
        const undo = step.undo
        if (undo) setLastUndo(undo)
        const undoAction = undo && { action: { label: 'Undo', onClick: () => undoWith(undo) } }
        if (step.stopped) {
          // Cut short by the server: what was done stays, with its Undo.
          drop()
          toast.error(`${verb} stopped after ${countText(step.done)}.`, { id: shown, description: step.stopped, ...undoAction })
          void sync()
        } else {
          toast(step.said ?? `${countText(step.done)} conversations`, { id: shown, ...undoAction })
          setTimeout(drop, 4000)
        }
      } catch (err) {
        drop()
        toast.error(`${verb} stopped. What was done stays done.`, { id: shown, description: err instanceof Error ? err.message : String(err) })
        void sync()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placeKey, folders, sync, undoWith]
  )

  const clearSelection = useCallback(() => {
    setSelection(sel.NONE)
    setSelecting(false)
    setOnly(null)
  }, [])
  const actOnSelection = useCallback(
    (action: Action) => {
      // Read, star and label keep the selection (the rows stay); the others take the rows away.
      if (action.kind !== 'read' && action.kind !== 'star' && action.kind !== 'label') clearSelection()
      if (selection.mode === 'all') void bulk(selection.query, selection.except, action)
      else void act(selection.ids, action)
    },
    [selection, act, bulk, clearSelection]
  )
  const setOnlySelected = useCallback((on: boolean) => setOnly(on ? listRows.filter((r) => sel.isSelected(selection, r.thread)) : null), [listRows, selection])

  const links = useData(() => mail.sessionLinks(), [])
  const sessions = useSessions()
  const sessionsOf = useCallback(
    (t: string) =>
      (links.data ?? [])
        .filter((l) => l.thread === t)
        .flatMap((l) => sessions.filter((s) => s.id === l.sessionId))
        .map((s) => ({ id: s.id, title: s.title, status: s.status, unread: s.unread, project: s.project })),
    [links.data, sessions]
  )

  // The Inbox's unread count (every mailbox's) on the sidebar view's logo.
  const inboxUnread = top.data?.counts.inbox
  useEffect(() => {
    if ('box' in place && place.box === 'inbox' && place.account === undefined) setCount(inboxUnread || undefined)
  }, [inboxUnread, placeKey])

  const placeName = nameOf(place, folders, several)
  const scope = scopeOf(place, placeName, accounts)
  const mailboxOf = useCallback((row: ListRow) => (several ? labelOf(row.account) : undefined), [several, labelOf])

  // Built once per change of the selection (each ticked row's drag carries it), stamped when it is handed over.
  const selectionBuilt = useMemo(
    () =>
      count > 0
        ? setItem({
            of: 'selection',
            count,
            rows: listRows.filter((r) => sel.isSelected(selection, r.thread)),
            scope,
            ...(selection.mode === 'ids' ? { ids: selection.ids } : { query: selection.query, except: selection.except }),
            path: pathOf(),
            mailbox: mailboxOf
          })
        : undefined,
    [count, listRows, selection, scope, pathOf, mailboxOf]
  )
  const selectionItem = useCallback((): Item => {
    if (!selectionBuilt?.set) return setItem({ of: 'selection', count: 0, rows: [], scope, path: pathOf() })
    return { ...selectionBuilt, set: { ...selectionBuilt.set, at: Date.now() } }
  }, [selectionBuilt, scope, pathOf])

  // What is on screen, for Ask agent and the chat's suggestion: the selection, else the open conversation, else a search.
  const [shown, setShown] = useState<Conversation>()
  const screen = useMemo((): ScreenContext | null => {
    if (embedded) return null
    if (count > 0) {
      return { kind: 'selection', label: `${countText(count)} selected`, count, scope, ids: selected.slice(0, 50), item: selectionItem }
    }
    if (thread) {
      const conv = shown?.thread === thread ? shown : undefined
      const row = listRows.find((r) => r.thread === thread)
      const subject = (conv?.subject ?? row?.subject ?? '').trim() || 'No subject'
      return {
        kind: 'item',
        label: subject,
        ids: [thread],
        item: async () => {
          const text = await mail.conversationText(thread, place).catch(() => undefined)
          const mailbox = several ? labelOf(conv?.account ?? row?.account) : undefined
          if (conv) return conversationItem(conv, text, pathOf(thread), mailbox)
          return { title: subject, id: thread, kind: 'Email', text: text?.text ?? `Email conversation: ${subject}`, path: pathOf(thread) }
        }
      }
    }
    if (q.trim()) {
      const total = matches ?? listRows.length
      return {
        kind: 'search',
        label: `Search in ${placeName || 'Mail'}`,
        count: total,
        query: q.trim(),
        scope,
        ids: listRows.slice(0, 50).map((r) => r.thread),
        item: () => setItem({ of: 'search', count: total, rows: listRows, scope, q: q.trim(), query, path: pathOf(), mailbox: mailboxOf })
      }
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedded, count, selected, selectionItem, thread, shown, listRows, q, matches, scope, placeName, query, pathOf, several, labelOf, mailboxOf])
  useScreenContext(screen)

  const value: Mail = {
    place,
    placeName,
    scope,
    accounts,
    several,
    accountOf,
    labelOf,
    thread,
    unreadTab,
    everywhere,
    folders,
    mailboxFolders,
    ...(top.error && { foldersError: top.error }),
    reloadFolders: () => {
      top.reload()
      each.reload()
    },
    rows,
    list: { page, error: listed.error, loading: listed.loading && !page, q, searching: !!q.trim() && (searched.loading || debounced !== q) },
    query,
    matches,
    problem,
    sync,
    act,
    actOnSelection,
    selection,
    setSelection,
    count,
    selected,
    isSelected,
    selecting: selecting || count > 0,
    setSelecting,
    onlySelected: !!only,
    setOnlySelected,
    clearSelection,
    selectionItem,
    width,
    pathOf,
    open,
    sessionsOf,
    embedded,
    focus,
    setFocus,
    ...(lastUndo && { undoLast: () => undoWith(lastUndo) }),
    more,
    setShown
  }

  // In Renshi's Notifications the conversation shows alone.
  const alone = embedded || (width === 'narrow' && !!thread)
  return (
    <MailContext.Provider value={value}>
      <ComposeProvider>
        <div ref={root} className="relative flex h-full min-h-0 w-full min-w-0" data-path={location.pathname}>
          {/* First: its "Mail" group comes after what the list and the conversation declare. */}
          {!embedded && <MailCommands />}
          {width === 'wide' && !embedded && <FolderNav />}
          {!alone && <ListColumn />}
          {(width !== 'narrow' || thread || embedded) && <Outlet />}
          {!embedded && count > 0 && <SelectionBar />}
          {!embedded && <ComposeDock />}
        </div>
      </ComposeProvider>
    </MailContext.Provider>
  )
}

/** A place's name: "Inbox" (with several mailboxes, every one's is "All inboxes"), or the folder's. */
export function nameOf(place: Place, folders: Folders | undefined, several = false): string {
  if ('box' in place) return several && place.account === undefined && place.box === 'inbox' ? 'All inboxes' : BOX_NAMES[place.box]
  if (!folders) return ''
  return folders.own.find((f) => f.path === place.folder)?.name ?? place.folder
}

/** A section of the page with a label for screen readers. */
export function Region({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={className}>
      {children}
    </section>
  )
}

