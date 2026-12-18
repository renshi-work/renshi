import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { AppNotification, NotificationAction, NotificationApp } from '../shared'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { DeleteNotificationsDialog } from './DeleteNotificationsDialog'
import { NotificationBar } from './NotificationBar'
import { NotificationMenuItems, type NotificationOptions } from './NotificationMenuItems'
import { NotificationPlainPage } from './NotificationPlainPage'
import { NotificationRow } from './NotificationRow'
import { useElementBelow } from '@/hooks/use-element-width'
import {
  actionsOf,
  appNameOf,
  archivableRead,
  archiveNotifications,
  attachNotifications,
  markRead,
  runAction,
  startFromNotifications
} from './list'
import { extendTo, selectAll, selectOne, step, toEdge, toggleIn, type Selection } from './selection'
import { isMac } from '@/lib/platform'
import { cn } from '@/lib/utils'

/** Narrower, the open notification covers the list. */
const NARROW = 800
/** Open this long, a notification is read. */
const READ_AFTER = 1000
/** Where a key pressed is not for the list: something is being typed, or a menu or a dialog has it. */
const TAKES_KEYS = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=menu], [role=dialog], [role=alertdialog], [role=listbox]'

/** What the part above the list can do with it (the screen's ⋯ menu). */
export interface PaneTools {
  /** Delete all / Delete all read ask first (`read`: only the read ones were asked for). */
  askDelete(list: AppNotification[], read: boolean): void
  /** Archive all read: those shown that are read and not archived yet (with `archivable`). */
  archiveRead(): void
  /** The pane is narrow: the open notification covers the list. */
  narrow: boolean
}

/**
 * The list of notifications and the open one beside it, under its bar, as the page of its own app that it names: the
 * Notifications screen's body, and an app being built's Notifications tab. Several are selected as in any list; their
 * options are the right-click menu, the bar and the keys.
 */
export function NotificationsPane({
  items,
  shown,
  apps,
  icons,
  place,
  setPlace,
  head,
  below,
  empty,
  renderPage,
  onOpen,
  openLabel,
  showBanner,
  archivable = false,
  marksArchived = false,
  embedded = false
}: {
  /** Everything listed (the open one is looked up there). */
  items: AppNotification[]
  /** What the list shows now, in order. */
  shown: AppNotification[]
  apps: NotificationApp[]
  /** Each app's logo, by app id. */
  icons: Record<string, string | undefined>
  place: Selection
  setPlace: (patch: Partial<Selection>) => void
  /** Above the rows: the screen's title row, tabs, search and trouble lines. */
  head?: (tools: PaneTools) => ReactNode
  /** Under the rows. */
  below?: ReactNode
  /** What an empty list shows. */
  empty: ReactNode
  /** The app's own page for an installation at a path; null when it is gone. One per installation, kept mounted. */
  renderPage: (installation: string, path: string) => ReactNode
  /** "Open in ‹app›": its page elsewhere. */
  onOpen: (n: AppNotification) => void
  /** That option's words, when not "Open in ‹app›". */
  openLabel?: string
  /** An app being built: Show as banner, first in the menu and the bar. */
  showBanner?: (n: AppNotification) => void
  /** Archive and Unarchive are offered (the Notifications screen, not an app being built's tab). */
  archivable?: boolean
  /** The list holds archived ones beside the others (All): they are marked, and archiving moves nothing. */
  marksArchived?: boolean
  /** Inside a tab, not a screen of its own: no window bar, and the keys only while it has the focus. */
  embedded?: boolean
}) {
  const { selected, together } = place
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const narrow = useElementBelow(rootRef, NARROW)
  const now = useMinute()

  // Several selected: what is done next is done to them all. Only those still shown count.
  const stillTogether = shown.filter((n) => together.includes(n.id))
  const several = stillTogether.length > 1 ? stillTogether : []
  const current = items.find((n) => n.id === selected)
  const open = several.length ? undefined : current
  /** What a key, the bar or the menu acts on. */
  const acting = several.length ? several : open ? [open] : []
  const appOf = (n: AppNotification) => apps.find((a) => a.app === n.app)
  const unread = shown.filter((n) => !n.read)
  const read = shown.filter((n) => n.read)

  const [asked, setAsked] = useState<{ list: AppNotification[]; read: boolean } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const shownIds = shown.map((n) => n.id)
  const select = (id: string | null) => setPlace(selectOne(id))
  const lead = place.lead ?? selected
  /** Shift: from the one selected first to this one. */
  const extend = (id: string) => setPlace(extendTo(shownIds, selected, id))
  /** ⌘ or Ctrl with a click: in or out. */
  const toggle = (id: string) => setPlace(toggleIn(acting.map((n) => n.id), selected, id))
  const askDelete = (what: AppNotification[], readOnly: boolean) => what.length && setAsked({ list: what, read: readOnly })

  // ---- the open one ----

  // Read once open for a second with Renshi in front; marked by hand meanwhile, that stands.
  const opening = open && `${open.id}@${open.at}`
  const settled = useRef<string>(undefined)
  const openRef = useRef(open)
  useLayoutEffect(() => {
    openRef.current = open
  })
  useEffect(() => {
    if (!opening) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => clearTimeout(timer)
    const start = () => {
      stop()
      timer = setTimeout(() => {
        const n = openRef.current
        if (settled.current === opening || !n) return
        settled.current = opening
        if (!n.read) void markRead([n], true)
      }, READ_AFTER)
    }
    if (document.hasFocus()) start()
    window.addEventListener('focus', start)
    window.addEventListener('blur', stop)
    return () => {
      stop()
      window.removeEventListener('focus', start)
      window.removeEventListener('blur', stop)
    }
  }, [opening])

  // Gone (deleted, snoozed) or out of this list (archived, unarchived): the next one opens when the user did it here;
  // none when its service did.
  const leaving = useRef<{ ids: string[]; next: string | null }>(undefined)
  const leave = (gone: AppNotification[]) => {
    const ids = gone.map((n) => n.id)
    // Only the open one moves: a batch without it (Archive all read) leaves the selection, and no record behind.
    if (!selected || !ids.includes(selected)) {
      leaving.current = undefined
      return
    }
    const last = shown.findLastIndex((n) => ids.includes(n.id))
    const next = shown[last + 1] ?? shown.findLast((n) => !ids.includes(n.id))
    leaving.current = { ids, next: next?.id ?? null }
  }
  const present = !!current
  const gone = selected !== null && (present ? !shownIds.includes(selected) : items.length > 0 || apps.length > 0)
  useLayoutEffect(() => {
    if (!gone) return
    const ours = !!selected && !!leaving.current?.ids.includes(selected)
    // Still listed elsewhere and not moved by the user here (a search that misses it): it stays open.
    if (present && !ours) return
    const next = !narrow && ours ? leaving.current!.next : null
    leaving.current = undefined
    setPlace({ selected: next, lead: null })
  }, [gone, present, selected, narrow, setPlace])

  // The open one's row, or the one a range ends on, is in view, and has the focus unless it is in the page or something is being typed.
  useEffect(() => {
    const row = lead && list.current?.querySelector<HTMLElement>(`[data-notification="${CSS.escape(lead)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'nearest' })
    const focused = document.activeElement
    if (embedded && !rootRef.current?.contains(focused)) return
    if (!page.current?.contains(focused) && !focused?.closest(TAKES_KEYS)) row.focus({ preventScroll: true })
  }, [lead, embedded])

  // Each app's page stays while its notifications are gone through: it moves from one to the next.
  const [pages, setPages] = useState<Record<string, string>>({})
  if (open?.page && pages[open.installation] !== open.page) setPages({ ...pages, [open.installation]: open.page })

  // All of them done with: what comes back later under the same id is not selected.
  const doneWith = together.length > 0 && !several.length
  useLayoutEffect(() => {
    if (doneWith) setPlace({ together: [] })
  }, [doneWith, setPlace])

  /** Archived or unarchived here: out of this list unless it holds both (All). */
  const archive = (what: AppNotification[], archived: boolean) => {
    if (!what.length) return
    if (!marksArchived) leave(what)
    void archiveNotifications(what, archived)
  }
  const archiveRead = () => archivable && archive(archivableRead(shown), true)

  const optionsOf = (of: AppNotification[]): NotificationOptions => ({
    toggleRead: () => {
      const live = of.filter((n) => !n.archived)
      if (!live.length) return
      settled.current = `${live[0].id}@${live[0].at}`
      void markRead(live, live.some((n) => !n.read))
    },
    ...(archivable && {
      archive: () => {
        const live = of.filter((n) => !n.archived)
        archive(live.length ? live : of, !!live.length)
      }
    }),
    // Deleting asks first, one too: it can't be undone.
    remove: () => void askDelete(of, false),
    start: () => void startFromNotifications(of),
    attach: (chat, name) => void attachNotifications(of, chat, name),
    act: (action, option) => {
      leave(of)
      void runAction(of, action, option)
    },
    open: () => onOpen(of[0]),
    ...(showBanner && of.length === 1 && { showBanner: () => showBanner(of[0]) })
  })

  // ---- the options under a right-click: one menu for the whole list ----

  const [menu, setMenu] = useState<{ id: string; asked?: NotificationAction } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  /** Asked from the keyboard: the event the menu opens on has no row under it. */
  const fromKeys = useRef<{ id: string; asked?: NotificationAction } | null>(null)
  // On one of those selected together, it is about them all.
  const about = several.some((n) => n.id === menu?.id) ? several : items.filter((n) => n.id === menu?.id)
  const openMenu = (id: string, asks?: NotificationAction) => {
    const row = several.length ? undefined : list.current?.querySelector(`[data-notification="${CSS.escape(id)}"]`)?.getBoundingClientRect()
    const pageBox = page.current!.getBoundingClientRect()
    const at = row?.height ? { clientX: row.left + 54, clientY: row.bottom - 8 } : { clientX: pageBox.left + 16, clientY: pageBox.top + 48 }
    fromKeys.current = { id, asked: asks }
    list.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...at }))
  }

  // ---- the keyboard: it belongs to this list, the page on the right leaves it alone (`useEmbedded`) ----

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (e.defaultPrevented || target.closest(TAKES_KEYS)) return
      // In a tab, only while it has the focus.
      if (embedded && !rootRef.current?.contains(target)) return
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      // ⌘A / Ctrl+A: the whole list; in the page on the right, its text.
      if ((e.metaKey || e.ctrlKey) && key === 'a' && !e.altKey && !e.shiftKey && !page.current?.contains(target)) {
        e.preventDefault()
        return setPlace(selectAll(shownIds, selected))
      }
      const up = key === 'ArrowUp' || key === 'Home'
      const edgeKey = key === 'Home' || key === 'End' || ((e.metaKey || e.ctrlKey) && (key === 'ArrowUp' || key === 'ArrowDown'))
      if (edgeKey && !e.altKey && !page.current?.contains(target)) {
        const edge = toEdge(shownIds, selected, up ? 'first' : 'last', e.shiftKey)
        e.preventDefault()
        if (edge) setPlace(edge)
        return
      }
      if (e.metaKey || e.ctrlKey) return
      const erase = key === 'Backspace' || key === 'Delete'
      const take = (run: () => void) => {
        e.preventDefault()
        run()
      }
      const move = (by: 1 | -1) => {
        const next = step(shownIds, { selected, together, lead: place.lead }, by, e.shiftKey)
        take(() => next && setPlace(next))
      }
      if ((key === 'ArrowDown' || key === 'ArrowUp') && !e.altKey) {
        // In the page on the right the arrows scroll it.
        if (!page.current?.contains(target)) move(key === 'ArrowDown' ? 1 : -1)
        return
      }
      if ((key === 'j' || key === 'k') && !e.altKey) return move(key === 'j' ? 1 : -1)
      if (e.repeat) return
      if (e.altKey && e.code === 'KeyU') return take(() => void markRead(unread, true))
      if (e.shiftKey && erase) return take(() => void askDelete(e.altKey ? shown : read, !e.altKey))
      if (archivable && key === 'e' && !e.altKey) return e.shiftKey ? take(archiveRead) : acting.length && take(() => optionsOf(acting).archive?.())
      if (isMac && ((e.shiftKey && key === 'F10') || key === 'ContextMenu')) return acting.length && take(() => openMenu(acting[0].id))
      if (e.altKey || e.shiftKey || !acting.length) return
      // Out of several, back to the one that was open.
      if (key === 'Escape') return take(() => select(several.length ? selected : null))
      const on = optionsOf(acting)
      if (key === 'u') return take(on.toggleRead)
      if (erase) return take(on.remove)
      const action = actionsOf(appOf(acting[0]), acting).find((a) => a.key?.toLowerCase() === key)
      if (action) take(() => (action.options?.length ? openMenu(acting[0].id, action) : on.act(action)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div
      ref={(el) => {
        rootRef.current = el
        setRoot(el)
      }}
      className="relative flex min-h-0 min-w-0 flex-1"
    >
      <section className={cn('flex min-h-0 flex-col', narrow ? 'min-w-0 flex-1' : 'w-95 shrink-0 border-r', narrow && open && 'hidden')}>
        {head && <PaneHead head={head} tools={{ askDelete, archiveRead, narrow }} />}
        <ContextMenu onOpenChange={setMenuOpen}>
          <ContextMenuTrigger asChild>
            <div
              ref={list}
              className="relative min-h-0 flex-1 overflow-y-auto"
              onContextMenu={(e) => {
                const id = (e.target as HTMLElement).closest<HTMLElement>('[data-notification]')?.dataset.notification
                const of = fromKeys.current ?? (id ? { id } : null)
                fromKeys.current = null
                if (of) setMenu(of)
                else e.preventDefault()
              }}
            >
              {shown.map((n) => (
                <NotificationRow
                  key={n.id}
                  notification={n}
                  app={appOf(n)}
                  icon={icons[n.app]}
                  now={now}
                  selected={several.length ? several.includes(n) : n.id === selected}
                  menuOpen={menuOpen && about.length === 1 && about[0] === n}
                  marked={marksArchived}
                  onPick={(e) => (e.shiftKey ? extend : (isMac ? e.metaKey : e.ctrlKey) ? toggle : select)(n.id)}
                />
              ))}
              {!shown.length && empty}
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-64">
            {about.length > 0 && (
              <NotificationMenuItems notifications={about} app={appOf(about[0])} menu="context" asked={menu?.asked} openLabel={openLabel} on={optionsOf(about)} />
            )}
          </ContextMenuContent>
        </ContextMenu>
        {below}
      </section>

      <section ref={page} className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col', narrow && !open && 'hidden')}>
        {acting.length > 0 ? (
          <NotificationBar
            notifications={acting}
            app={appOf(acting[0])}
            on={optionsOf(acting)}
            openLabel={openLabel}
            embedded={embedded}
            onBack={narrow ? () => select(null) : undefined}
          />
        ) : (
          !embedded && <div className="absolute inset-x-0 top-0 h-11 app-drag" />
        )}
        {!open && (
          <p role="status" className="m-auto text-sm text-muted-foreground">
            {several.length ? `${several.length} notifications selected` : 'No notification selected'}
          </p>
        )}
        {Object.entries(pages).map(([installation, path]) => {
          const content = renderPage(installation, path)
          if (!content) return null
          return (
            <div key={installation} className={cn('flex min-h-0 flex-1 flex-col', !(open?.page && open.installation === installation) && 'hidden')}>
              {content}
            </div>
          )
        })}
        {open && !open.page && <NotificationPlainPage notification={open} appName={appNameOf(apps, open.app)} now={now} />}
      </section>

      <DeleteNotificationsDialog asked={asked} apps={apps} container={root} onDelete={(gone) => !asked?.read && leave(gone)} onClose={() => setAsked(null)} />
    </div>
  )
}

/** The part above the list, given what it can do with it (its handlers run on events, not while it draws). */
function PaneHead({ head, tools }: { head: (tools: PaneTools) => ReactNode; tools: PaneTools }) {
  return head(tools)
}

/** The time, again every minute: the rows say how long ago. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
