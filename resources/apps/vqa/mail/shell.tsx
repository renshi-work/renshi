import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from '@renshi/ui'
import { setCount, useData, useEmbedded, useQuery, useSessions } from '@renshi/app'
import { mail } from './calls'
import { ComposeDock, ComposeProvider } from './compose/compose'
import { FolderNav } from './folders'
import { MailCommands } from './keys'
import { ListColumn } from './list'
import { BOX_NAMES, conversationPath, placePath, type Action, type Box, type Folders, type ListPage, type ListRow, type Place, type Problem } from './types'

/**
 * The layout of every list and conversation page: the folders (from 1152 px), the list, the open conversation, and the
 * messages being written docked at the bottom right. It holds what they share: where the user is, the list with the
 * actions done on it before the server answers, the selection, the server's news.
 */

/** How wide Mail is: wide shows the folders column, medium the list beside the conversation, narrow one at a time. */
export type Width = 'wide' | 'medium' | 'narrow'
export const WIDE = 1152
export const MEDIUM = 720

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
  /** "Inbox", or the folder's name. */
  placeName: string
  /** The open conversation, by its id. */
  thread?: string
  unreadTab: boolean
  /** Search every folder (the search's "All folders"). */
  everywhere: boolean
  folders?: Folders
  /** The rows on screen: the list with the actions taken and not yet answered. */
  rows: ListRow[]
  list: ListState
  /** The server was not reached at the last try: the copy stays on screen. */
  problem: Problem | null
  /** Asks the server for news now (the list's "Try again", Reload). */
  sync: () => Promise<void>
  /** Archive, delete, move, read, star…: shown at once, then done on the server, with Undo in a toast. */
  act: (threads: string[], action: Action, options?: { quiet?: boolean }) => Promise<boolean>
  selection: string[]
  setSelection: (threads: string[]) => void
  /** Select mode (the Select button): rows show their check boxes. */
  selecting: boolean
  setSelecting: (on: boolean) => void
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
    default:
      return { hide: true }
  }
}

export function MailShell() {
  const params = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const embedded = useEmbedded()
  const place: Place = useMemo(() => (params.folder != null ? { folder: params.folder } : { box: (params.box ?? 'inbox') as Box }), [params.folder, params.box])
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

  const folders = useData(() => mail.folders(), [])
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
  const [pending, setPending] = useState<{ id: number; threads: string[]; hide: boolean; patch?: Partial<ListRow> }[]>([])
  const searchedPage = debounced.trim() && debounced === q ? searched.data : undefined
  const page = searchedPage ?? listed.data
  const rows = useMemo(() => {
    let out = page?.rows ?? []
    for (const p of pending) {
      if (p.hide) out = out.filter((r) => !p.threads.includes(r.thread))
      else if (p.patch) out = out.map((r) => (p.threads.includes(r.thread) ? { ...r, ...p.patch } : r))
    }
    return out
  }, [page, pending])

  const [selection, setSelection] = useState<string[]>([])
  const [selecting, setSelecting] = useState(false)
  useEffect(() => {
    setSelection([])
    setSelecting(false)
  }, [placeKey])

  const pathOf = useCallback(
    (t?: string) => {
      const base = t ? conversationPath(place, t) : placePath(place)
      const query = new URLSearchParams()
      if (unreadTab) query.set('tab', 'unread')
      if (q) query.set('q', q)
      if (everywhere) query.set('all', '1')
      const text = query.toString()
      return text ? `${base}?${text}` : base
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placeKey, unreadTab, q, everywhere]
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
        const what = action.kind === 'archive' ? 'archive it' : action.kind === 'delete' ? 'move it to Trash' : action.kind === 'move' ? 'move it' : 'do it'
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

  // The Inbox's unread count on the sidebar view's logo.
  const inboxUnread = folders.data?.counts.inbox
  useEffect(() => {
    if ('box' in place && place.box === 'inbox') setCount(inboxUnread || undefined)
  }, [inboxUnread, placeKey])

  const value: Mail = {
    place,
    placeName: folders.data ? nameOf(place, folders.data) : '',
    thread,
    unreadTab,
    everywhere,
    folders: folders.data,
    rows,
    list: { page, error: listed.error, loading: listed.loading && !page, q, searching: !!q.trim() && (searched.loading || debounced !== q) },
    problem,
    sync,
    act,
    selection,
    setSelection,
    selecting: selecting || selection.length > 0,
    setSelecting,
    width,
    pathOf,
    open,
    sessionsOf,
    embedded,
    focus,
    setFocus,
    ...(lastUndo && { undoLast: () => undoWith(lastUndo) }),
    more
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
          {!embedded && <ComposeDock />}
        </div>
      </ComposeProvider>
    </MailContext.Provider>
  )
}

export function nameOf(place: Place, folders: Folders): string {
  if ('box' in place) return BOX_NAMES[place.box]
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
