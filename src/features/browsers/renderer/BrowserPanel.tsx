import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useDefaultLayout } from 'react-resizable-panels'
import {
  CameraIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleDotIcon,
  CircleXIcon,
  EllipsisIcon,
  BookmarkIcon,
  HistoryIcon,
  Maximize2Icon,
  Minimize2Icon,
  MessageSquarePlusIcon,
  MousePointerClickIcon,
  PlusIcon,
  PrinterIcon,
  PuzzleIcon,
  RotateCwIcon,
  SearchIcon,
  SquareTerminalIcon,
  StarIcon,
  TriangleAlertIcon,
  XIcon
} from 'lucide-react'
import { bookmarksOf, CHROME_WEB_STORE_URL, type ToolbarExtension } from '../shared'
import type { Capture, ElementPick, ScreenshotFrame } from '../../captures/shared'
import type { BookmarkOwner, BrowserState, ViewportPreset } from '../shared'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Rect } from '../../../shared/core/workspace'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup } from '@renshi/design/components/button-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
import { Separator } from '@renshi/design/components/separator'
import { Spinner } from '@renshi/design/components/spinner'
import { BookmarkCard } from './BookmarkCard'
import { BrowserAddressBar } from './BrowserAddressBar'
import { BrowserBookmarksBar } from './BrowserBookmarksBar'
import { BrowserHistoryView } from './BrowserHistoryView'
import { BrowserNewTabPage } from './BrowserNewTabPage'
import { BrowserFindBar } from './BrowserFindBar'
import { BrowserTabStrip } from './BrowserTabStrip'
import { BrowserViewportMenu, BrowserViewportSubmenu } from './BrowserViewportMenu'
import { ChatBadge } from '@/chat/ChatBadge'
import { ChatTargetMenu } from '@/chat/ChatTargetMenu'
import { ToolbarButton } from '@/components/ToolbarButton'
import { useElementWidth } from '@/hooks/use-element-width'
import { useOverlayOpen } from '@/hooks/use-overlay-open'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { bookmarkFor } from './browser-history'
import { severalChats, useChatTargets } from '@/chat/chat-targets'
import { errorMessage } from '@/lib/errors'
import {
  AnnotationDialog,
  ClipFailedRow,
  RecordingSavedRow,
  ScreenshotEditor,
  capturesClient,
  clearClipNotice,
  formatDuration,
  startRecording,
  stopRecording,
  useClipArrivals,
  useClipNotice
} from '../../captures/renderer'
import { markArrived } from '@/chat/composer/arrivals'
import { clearRecordingNotice, noteRecording, noticeChat, settleRecordingNotice, useRecordingNotice } from './recording-notice'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import type { BrowserTool } from '@/lib/workspace'
import { browserExtensionsClient, browsersClient } from './client'
import { ExtensionRows, useAddingOn } from './extensions/ExtensionRows'
import { MoreMenuExtensions, openExtensionPopup, ToolbarExtensions, useDeferredPopup, type PanelExtensions } from './extensions/ToolbarExtensions'
import { moreMenuExtensions } from './extensions/toolbar-extensions'
import type { ExtensionActions } from './extensions/ExtensionIconMenu'
import { escapeLeavesFullScreen } from './strip'
import { focusHeir, isCompact, isNarrowest, toolbarPlaces, type FocusPart } from './toolbar'
import { AddSiteViewIcon, SiteViewOnIcon } from './site-view-icons'
import { addSiteView, removeSiteView, undoSiteView } from './site-view-actions'
import { clearSiteViewNotice, pageViewName, samePage, siteViewOffer, useSiteViewNotice } from './site-views'
import { SiteViewRow } from './SiteViewRow'
import { ignore, report } from '@/lib/report'

const DEVTOOLS_SPLIT_KEY = 'renshi:browser-devtools-split'

/** A request for the caret in the address bar: a new `count` asks; `tab`, a new tab's id, waits for that tab's bar. */
export interface AddressFocus {
  count: number
  tab?: string
}
const NO_ADDRESS_FOCUS: AddressFocus = { count: 0 }

/** A tool's tooltip: its name, then why it is off (or how to cancel it). */
function toolTip(name: string, detail?: ReactNode) {
  return (
    <span className="flex flex-col gap-0.5">
      <span>{name}</span>
      {detail && <span className="opacity-70">{detail}</span>}
    </span>
  )
}

/**
 * Native views (the page, its DevTools) are layered over this window; keeps
 * one glued to its placeholder element while `active`.
 */
function useNativeViewBounds(slot: RefObject<HTMLDivElement | null>, report: (rect: Rect | null) => void, active: boolean, key: string) {
  useEffect(() => {
    const el = slot.current
    if (!el || !active) return
    const update = () => {
      const r = el.getBoundingClientRect()
      report({ x: r.left, y: r.top, width: r.width, height: r.height })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      report(null)
    }
  }, [slot, report, active, key])
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/**
 * One browser of the session, over the whole workspace panel: its row of pages (from two on), the toolbar (history,
 * address, New tab while there is no row, page size, Comment, Screenshot, Record, DevTools, Full screen, ⋯ for the rest
 * and the browser itself; `toolbarPlaces` says what a narrow panel leaves to ⋯) and the page.
 * Comments, screenshots and recordings go to `chatId`, the chat on screen, unless the user picks another chat or a
 * new one when saving them (a recording: when stopping it; by default the chat on screen when it started).
 */
export function BrowserPanel({
  sessionId,
  browserId,
  name,
  chatId,
  state,
  busy,
  menu,
  focusAddress = NO_ADDRESS_FOCUS,
  findRequested = false,
  onFindRequestHandled,
  toolRequested,
  onToolRequestHandled,
  driver,
  project,
  projectName,
  environments,
  owner,
  bookmarkOwner,
  identity,
  historyRequested = false,
  onHistoryRequestHandled,
  bookmarkRequested = false,
  onBookmarkRequestHandled,
  siteViewRequested = false,
  onSiteViewRequestHandled,
  chatsAttached = [],
  onViewCapture,
  fullScreen = false,
  onToggleFullScreen,
  banner,
  extensions
}: {
  sessionId: string
  /** Every control acts on this browser. */
  browserId: BrowserId
  name: string
  /** The chat on screen: comments, screenshots and recordings go to its next message by default. */
  chatId: ChatId
  state: BrowserState | null
  /** The agent driving it is working; recording would capture its actions as the user's, and picking would catch its clicks. */
  busy: boolean
  /** The browser's own actions (Give to chat, Take back, Close), in the toolbar's ⋯. */
  menu?: ReactNode
  /** A new value puts the caret in the address bar (⌘L; ⌘T's new tab, named by `tab`). */
  focusAddress?: AddressFocus
  /** Find in page was asked for (⌘F, the palette): open it and put the caret in its field. */
  findRequested?: boolean
  onFindRequestHandled?: () => void
  /** A tool's shortcut or the palette asked for it in this browser: Comment (or stop picking), Screenshot, Record (or stop). */
  toolRequested?: BrowserTool
  onToolRequestHandled?: () => void
  /** The chat whose agent drives this browser (named in the chat menu). */
  driver?: ChatId
  /** The session's project (folder): its environments, the scope of its history. */
  project: string
  projectName: string
  /** The project's environments with a URL, the session's own first (suggestions, the bar, the new-tab page). */
  environments: { name: string; url: string }[]
  /** Whose history this browser keeps: its identity's name, or null for a Private browser. */
  owner: string | null
  /** Whose bookmarks it shows: its identity's id, or the Private browsers'. */
  bookmarkOwner: BookmarkOwner
  /** The identity it is open on (unset: a Private browser): its page can be added as a view of the project. */
  identity?: string
  /** History was asked for (⌘Y, the palette): it opens, or closes when open. */
  historyRequested?: boolean
  onHistoryRequestHandled?: () => void
  /** Bookmarking the page was asked for (⌘D, the palette). */
  bookmarkRequested?: boolean
  onBookmarkRequestHandled?: () => void
  /** Adding the page as a view of the project was asked for (the palette). */
  siteViewRequested?: boolean
  onSiteViewRequestHandled?: () => void
  /** What each chat's next message holds: the row after Stop shows while its recording waits in one. */
  chatsAttached?: readonly { id: ChatId; attached: readonly string[] }[]
  /** Shows a capture in the Captures tab (the row's View in Captures). */
  onViewCapture?: (id: string) => void
  /** The browser fills the window (core's `workspace/full-screen.ts`): its tab strip is the window's top bar. */
  fullScreen?: boolean
  /** Enters full screen (the toolbar's button) or leaves it (the strip's end button). */
  onToggleFullScreen?: () => void
  /** A row right under the toolbar (core's: in full screen, a chat waiting on the user). */
  banner?: ReactNode
  /** Its identity's Chrome extensions: the toolbar's icons and puzzle, their rows, ⋯'s line (none given: none of it). */
  extensions?: PanelExtensions
}) {
  const targets = useChatTargets()
  /** Where a saved capture went: that chat is shown, the caret in its composer, or a chat tab opens with it attached. */
  const delivered = (capture: Capture | undefined, to: ChatId | null) => {
    if (to) targets?.show(to)
    else if (capture) targets?.newChat(capture)
  }
  const root = useRef<HTMLElement>(null)
  // The workspace's browser area, for History's confirmation (scoped to it).
  const [rootEl, setRootEl] = useState<HTMLElement | null>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const overlayOpen = useOverlayOpen()
  // Picture of the page shown in its place while an overlay hides the native view.
  const [snapshot, setSnapshot] = useState<string | null>(null)
  const width = useElementWidth(root)
  const compact = isCompact(width)
  const hasPage = !!state?.url
  const [error, setError] = useState('')

  const recording = state?.recording
  // With several open chats, the Stop button names the chat the recording goes to: the one it was started for, or the
  // chat on screen once that one is closed (as main does).
  const recordingTo =
    recording && severalChats(targets)
      ? (targets.chats.find((c) => c.id === recording.chat) ?? targets.chats.find((c) => c.id === chatId))
      : undefined
  const [recordBusy, setRecordBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!recording) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [recording])

  /** `target` when stopping: the chat picked (null: a new one); by default the one it was started for. */
  const toggleRecording = async (target?: ChatId | null) => {
    setRecordBusy(true)
    setError('')
    try {
      if (recording) {
        // The next step is describing what was recorded: the chip is waiting in the composer.
        const saved = await stopRecording(browserId, target)
        // The row under the toolbar says where it went, and its chip is ringed as it lands in the message box.
        if (saved) {
          noteRecording(browserId, saved)
          markArrived(saved.id)
        }
        // By default it goes where main put it: the chat it was started for, or the one on screen once that one closed.
        delivered(saved, target === undefined ? (saved?.capturedIn ?? chatId) : target)
      } else await startRecording(sessionId, browserId, chatId)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRecordBusy(false)
    }
  }

  // After Stop, the row saying where the recording went: while it waits in a chat's message box, until dismissed,
  // viewed, or another recording, pick or screenshot starts here.
  const notice = useRecordingNotice(browserId)
  const noticeIn = notice ? noticeChat(notice.recording.id, chatsAttached) : null
  useEffect(() => settleRecordingNotice(browserId, noticeIn), [browserId, noticeIn])
  const noticeTo = noticeIn && severalChats(targets) ? (targets.chats.find((c) => c.id === noticeIn) ?? null) : null

  // Commenting: the user picks an element in the page, then writes what should change.
  const picking = !!state?.picking
  const [picked, setPicked] = useState<{ browserId: BrowserId; pick: ElementPick } | null>(null)
  const pick = picked?.browserId === browserId ? picked.pick : null
  const togglePicking = async (point?: { x: number; y: number }) => {
    setError('')
    if (picking) return void capturesClient.cancelPick(browserId).catch(ignore)
    try {
      const result = await capturesClient.pick(browserId, point)
      if (result) setPicked({ browserId, pick: result })
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  // Leaving the browser (another tab or session) ends picking, and a screenshot in progress.
  useEffect(() => () => void capturesClient.cancelPick(browserId).catch(ignore), [browserId])
  // "Comment on This Element" in the page's right-click menu: that element, without the pick step.
  const commentAt = useRef(togglePicking)
  useEffect(() => {
    commentAt.current = togglePicking
  })
  useEffect(
    () =>
      browsersClient.on('comment', (e) => {
        if (e.browserId === browserId) void commentAt.current(e.point)
      }),
    [browserId]
  )

  // Screenshot: the page freezes (a picture of it in place of the native view) and the editor covers the toolbar and page.
  const [capture, setCapture] = useState<{ browserId: BrowserId; frame: ScreenshotFrame } | null>(null)
  const shot = capture?.browserId === browserId ? capture.frame : null
  const [shotBusy, setShotBusy] = useState(false)
  const canShoot = hasPage && !recording && !picking && !shotBusy
  // A recording, a pick or a screenshot starting here ends the row after Stop.
  const toolStarted = !!recording || picking || !!shot || shotBusy
  useEffect(() => {
    if (toolStarted) clearRecordingNotice(browserId)
  }, [toolStarted, browserId])
  // A clip from the page's menu (or ⌃⇧Q) lands in the chat on screen: the caret goes to its message box. A picture it
  // could not read gives the row offering a screenshot instead, which a screenshot here ends.
  const clipNotice = useClipNotice(browserId)
  useClipArrivals(browserId, (to) => {
    if (to && to === chatId) targets?.show(to)
  })
  const shooting = !!shot || shotBusy
  useEffect(() => {
    if (shooting) clearClipNotice(browserId)
  }, [shooting, browserId])
  const freeze = () =>
    capturesClient.startScreenshot(browserId).then(
      (frame) => setCapture({ browserId, frame }),
      (err) => setError(errorMessage(err))
    )
  const startScreenshot = () => {
    setError('')
    setShotBusy(true)
    void freeze().finally(() => setShotBusy(false)).catch(ignore)
  }
  const cancelScreenshot = () => {
    setCapture(null)
    void capturesClient.cancelScreenshot(browserId).catch(ignore)
  }
  useEffect(() => {
    if (!shot) return
    browsersClient.setHidden(true)
    return () => browsersClient.setHidden(false)
  }, [shot])
  // A tool's shortcut (or the palette) asks once. Comment and Record toggle; a screenshot under way stays as it is.
  // Each does nothing while its button is off.
  useEffect(() => {
    if (!toolRequested) return
    onToolRequestHandled?.()
    if (toolRequested === 'screenshot') {
      if (canShoot && !shot) void freeze()
    } else if (toolRequested === 'comment') {
      // Both set state as they start: after this effect, not in it.
      if (picking || (hasPage && !busy && !recording && !shot)) queueMicrotask(() => void togglePicking())
    } else if (recording ? !recordBusy : hasPage && !busy && !recordBusy && !picking && !shot) queueMicrotask(() => void toggleRecording())
    // Only a new request starts one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolRequested])

  // History lies over the page (the native view steps aside); the tab strip, toolbar and bookmarks bar stay.
  const [historyOpen, setHistoryOpen] = useState(false)
  useEffect(() => {
    if (!historyOpen) return
    browsersClient.setHidden(true)
    return () => browsersClient.setHidden(false)
  }, [historyOpen])
  // A request opens it (or closes it when open), once.
  const [historyAsked, setHistoryAsked] = useState(false)
  if (historyRequested !== historyAsked) {
    setHistoryAsked(historyRequested)
    if (historyRequested) setHistoryOpen((open) => !open)
  }
  useEffect(() => {
    if (historyRequested) onHistoryRequestHandled?.()
    // Only a new request is handled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyRequested])

  // Its bookmarks: its identity's, or the Private browsers', in every project.
  const settings = useSettings()
  const bookmarks = useMemo(() => bookmarksOf(settings, bookmarkOwner), [settings, bookmarkOwner])
  const barShown = settings.bookmarksBar && bookmarks.length > 0
  const [favicons, setFavicons] = useState<Record<string, string>>({})
  const loadPages = useCallback(() => browsersClient.historyPages(browserId), [browserId])
  useEffect(() => {
    if (!barShown) return
    let cancelled = false
    browsersClient.historyPages(browserId).then(
      (result) => !cancelled && setFavicons(result.favicons),
      () => {}
    )
    return () => {
      cancelled = true
    }
  }, [barShown, browserId])
  const pageBookmark = bookmarkFor(bookmarks, state?.url ?? '')
  // The bookmark whose card is open: under the star ('star') or under its place on the bar.
  const [editing, setEditing] = useState<{ id: string; at: 'star' | 'bar' } | null>(null)
  const bookmarkPage = async () => {
    const url = state?.url
    if (!url || !/^https?:/i.test(url)) return
    if (pageBookmark) return setEditing({ id: pageBookmark.id, at: 'star' })
    try {
      const next = await applySettings({ type: 'bookmark.set', owner: bookmarkOwner, bookmark: { name: state?.title || new URL(url).host, url } })
      const added = bookmarkFor(bookmarksOf(next, bookmarkOwner), url)
      if (added) setEditing({ id: added.id, at: 'star' })
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  useEffect(() => {
    if (!bookmarkRequested) return
    onBookmarkRequestHandled?.()
    // Not cancelled when the request is marked handled (that re-render runs this effect's cleanup).
    setTimeout(() => void bookmarkPage())
    // Only a new request bookmarks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarkRequested])
  const toggleBar = () => void applySettings({ type: 'preference', key: 'bookmarksBar', value: !settings.bookmarksBar }).catch(() => {})
  const open = (url: string, newTab: boolean, background = false) =>
    void (newTab ? browsersClient.newTab(browserId, url, background) : browsersClient.navigate(browserId, url))
  const starBookmark = editing?.at === 'star' ? bookmarks.find((b) => b.id === editing.id) : undefined

  // Add as a view (site views, CLAUDE.md here): on an identity's web page, the project's view of it or a button to add one.
  const url = state?.url ?? ''
  const siteViews = settings.projects[project]?.siteViews
  const offer = siteViewOffer({ identity, url, views: siteViews })
  const toggleSiteView = (only?: 'add') => {
    if (offer.kind === 'none' || !identity || (only && offer.kind !== only)) return
    setError('')
    const at = { browserId, url }
    const favicon = state?.tabs.find((t) => t.id === state.activeTab)?.favicon
    const done =
      offer.kind === 'add'
        ? addSiteView(project, { identity, url, name: pageViewName(state?.title ?? '', url), ...(favicon && { favicon }) }, at)
        : removeSiteView(project, offer.view, at)
    void done.catch((err) => setError(errorMessage(err)))
  }
  useEffect(() => {
    if (!siteViewRequested) return
    onSiteViewRequestHandled?.()
    // It sets state as it starts: after this effect, not in it.
    queueMicrotask(() => toggleSiteView('add'))
    // Only a new request adds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteViewRequested])
  // The row after Add or Remove: until dismissed, undone, or the browser goes to another page.
  const viewNotice = useSiteViewNotice(browserId)
  const noticePage = viewNotice?.url
  useEffect(() => {
    if (noticePage !== undefined && !samePage(noticePage, url)) clearSiteViewNotice(browserId)
  }, [noticePage, url, browserId])
  const viewNoticeIdentity = viewNotice && settings.browserIdentities.find((i) => i.id === viewNotice.view.identity)?.name

  // Chrome DevTools for the page, docked under it in its own native view.
  const devtoolsSlot = useRef<HTMLDivElement>(null)
  const devtoolsOpen = !!state?.devtools
  const [devtoolsSnapshot, setDevtoolsSnapshot] = useState<string | null>(null)
  const split = useDefaultLayout({
    id: DEVTOOLS_SPLIT_KEY,
    storage: localStorage,
    panelIds: devtoolsOpen ? ['page', 'devtools'] : ['page'],
    onlySaveAfterUserInteractions: true
  })
  const errors = state?.console?.errors ?? 0
  const warnings = state?.console?.warnings ?? 0
  const consoleSummary =
    errors || warnings
      ? [errors && plural(errors, 'error'), warnings && plural(warnings, 'warning')].filter(Boolean).join(', ') + ' since the last navigation'
      : 'No console errors since the last navigation'

  // This browser's active tab is the view on top while the panel shows it.
  useEffect(() => {
    browsersClient.show(browserId)
    return () => browsersClient.show(null)
  }, [browserId])

  // Without a page the view would be a blank white rectangle over the empty state: keep it unplaced.
  useNativeViewBounds(slot, browsersClient.setBounds, hasPage, browserId)
  useNativeViewBounds(devtoolsSlot, browsersClient.setDevtoolsBounds, devtoolsOpen, browserId)

  // The address field takes a picture of the page as it gets the focus, so the suggestions open over it at once.
  const prefetched = useRef<Promise<string | null> | null>(null)
  const onAddressFocus = useCallback(
    (focused: boolean) => {
      prefetched.current = focused && hasPage ? browsersClient.snapshot(browserId) : null
    },
    [browserId, hasPage]
  )
  useEffect(() => {
    // A screenshot shows its own picture of the page and keeps the view hidden itself, as History hides it.
    if (!overlayOpen || shot || historyOpen) return
    let cancelled = false
    const page = prefetched.current ?? browsersClient.snapshot(browserId)
    void Promise.all([page, devtoolsOpen ? browsersClient.snapshot(browserId, 'devtools') : null]).then(
      ([page, devtools]) => {
        if (cancelled) return
        setSnapshot(page)
        setDevtoolsSnapshot(devtools)
        browsersClient.setHidden(true)
      }
    ).catch(ignore)
    return () => {
      cancelled = true
      browsersClient.setHidden(false)
      setSnapshot(null)
      setDevtoolsSnapshot(null)
    }
  }, [overlayOpen, browserId, devtoolsOpen, shot, historyOpen])

  // The address bar is mounted afresh for each tab (its `key`), and a new tab's state may arrive after `newTab`
  // resolves: focusing then would focus the old tab's bar, removed a moment later. So the caret waits for the bar of
  // the tab it was asked for.
  const activeTab = state?.activeTab ?? null
  const shownTab = useRef(activeTab)
  const addressFor = useRef<string | null>(null)
  const focusAddressOf = (tab?: string) => {
    if (!tab || tab === shownTab.current) address.current?.focus()
    else addressFor.current = tab
  }
  useEffect(() => {
    shownTab.current = activeTab
    if (!activeTab || addressFor.current !== activeTab) return
    addressFor.current = null
    address.current?.focus()
  }, [activeTab])
  // A changed `focusAddress` focuses the address bar; the value it mounted with does not.
  const focusedFor = useRef(focusAddress.count)
  useEffect(() => {
    if (focusAddress.count === focusedFor.current) return
    focusedFor.current = focusAddress.count
    focusAddressOf(focusAddress.tab)
  }, [focusAddress])
  const newTab = async () => focusAddressOf(await browsersClient.newTab(browserId))

  // Find in page: the active tab's row (state.find, kept in main per tab). Its field takes the caret once the row is
  // there and no menu or palette is open (closing one gives the focus back to what had it before).
  const findField = useRef<HTMLInputElement>(null)
  const find = state?.find
  const findShown = !!find && !picking
  const wantFindFocus = useRef(false)
  const focusFindField = useCallback(() => {
    if (!wantFindFocus.current || !findField.current || overlayOpen) return
    wantFindFocus.current = false
    setTimeout(() => {
      findField.current?.focus()
      findField.current?.select()
    })
  }, [overlayOpen])
  const openFind = () => {
    if (!find) report(browsersClient.find(browserId, 'open'), 'Could not search the page')
    wantFindFocus.current = true
    focusFindField()
  }
  useEffect(() => {
    if (!findRequested) return
    onFindRequestHandled?.()
    if (hasPage) openFind()
    // Only a new request opens it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findRequested])
  useEffect(() => focusFindField(), [findShown, focusFindField])

  // Esc leaves full screen while nothing else wants it (`escapeLeavesFullScreen`); in the page the page keeps it.
  const escapeLeaves = useRef<(e: KeyboardEvent) => boolean>(() => false)
  useEffect(() => {
    escapeLeaves.current = (e) => {
      const target = e.target instanceof HTMLElement ? e.target : null
      const textField = !!target && (target.isContentEditable || !!target.closest('input, textarea, select'))
      return escapeLeavesFullScreen({ defaultPrevented: e.defaultPrevented, overlay: overlayOpen, textField, picking, shot: !!shot, history: historyOpen })
    }
  })
  useEffect(() => {
    if (!fullScreen || !onToggleFullScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && escapeLeaves.current(e)) onToggleFullScreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullScreen, onToggleFullScreen])

  // Its identity's extensions (canvas "Browser extensions", rows 1, 2, 5, 6): the pinned icons and the puzzle, their
  // popups (a native window under the icon, closed by any Renshi menu or dialog opening), the rows under the toolbar.
  const extState = state?.extensions
  const extIdentity = extensions?.identity ?? null
  const adding = useAddingOn(extIdentity?.id)
  const openPopup = useDeferredPopup((item: { id: string; name: string }) => openExtensionPopup(toolbar.current, browserId, item))
  const popupOpen = !!extState?.popup
  useEffect(() => {
    if (overlayOpen && popupOpen) browserExtensionsClient.closePopup()
  }, [overlayOpen, popupOpen])
  const setExtension = (item: ToolbarExtension, change: { off?: boolean; pinned?: boolean }) =>
    extIdentity && report(applySettings({ type: 'extension.set', identity: extIdentity.id, id: item.id, change }), `Could not change ${item.name}`)
  const extensionActions: ExtensionActions = {
    open: openPopup,
    setPinned: (item, pinned) => setExtension(item, { pinned }),
    setOff: (item, off) => setExtension(item, { off }),
    options: (item) => extIdentity && report(browserExtensionsClient.openOptions(extIdentity.id, item.id, browserId), `Could not open the options of ${item.name}`),
    remove: (item) => extensions?.onRemove({ id: item.id, name: item.name }),
    manage: () => extensions?.onManage()
  }
  const moreExtensions = extensions ? moreMenuExtensions(!!extIdentity, extState) : null
  const openStore = () => report(browsersClient.newTab(browserId, CHROME_WEB_STORE_URL), 'Could not open the Chrome Web Store')
  const [moreOpen, setMoreOpen] = useState(false)
  const identityName = (id: string) => settings.browserIdentities.find((i) => i.id === id)?.name ?? 'this identity'

  const errorRow = error && (
    <div role="alert" className="flex h-8 shrink-0 items-center gap-2 border-b bg-destructive/10 px-3 text-xs text-destructive">
      <CircleAlertIcon className="size-3.5 shrink-0" />
      <span className="truncate">{error}</span>
      <Button variant="ghost-destructive" size="icon-xs" className="ml-auto" aria-label="Dismiss" onClick={() => setError('')}>
        <XIcon />
      </Button>
    </div>
  )

  const tabs = state?.tabs ?? []
  const places = toolbarPlaces({ pages: tabs.length, compact, narrowest: isNarrowest(width), fullScreen, picking, recording: !!recording })
  const viewport = {
    value: state?.viewport ?? 'fit',
    onChange: (v: ViewportPreset) => report(browsersClient.viewport(browserId, v), 'Could not change the viewport')
  }
  // Picking can always be stopped.
  const commentOff = !picking && (!hasPage || busy || !!recording || !!shot)

  // The control in focus may go away: the tab or × of a page that closes, or a button that moves between the row, the
  // toolbar and ⋯. Its heir takes the focus then. (React calls no onBlur for an element it removes.)
  const focusPart = useRef<FocusPart | null>(null)
  const handingFocus = useRef(false)
  useLayoutEffect(() => {
    const lost = focusPart.current
    if (!lost || document.activeElement !== document.body) return
    focusPart.current = null
    const find = (part: FocusPart) => root.current?.querySelector<HTMLElement>(`[data-focus-part="${part}"]${part === 'tab' ? '[aria-selected="true"]' : ''}`)
    const heir = focusHeir(lost, (part) => !!find(part))
    handingFocus.current = true
    if (heir) find(heir)?.focus()
    handingFocus.current = false
  })

  return (
    // data-browser-id: the zoom keys zoom this page while focus is anywhere in its panel (App).
    <section
      ref={(el) => {
        root.current = el
        setRootEl(el)
      }}
      data-browser-id={browserId}
      className="flex min-w-0 flex-1 flex-col"
      onFocus={(e) => {
        focusPart.current = (e.target.closest<HTMLElement>('[data-focus-part]')?.dataset.focusPart as FocusPart | undefined) ?? null
      }}
      onBlur={() => {
        focusPart.current = null
      }}
    >
      {/* Switching tabs under a frozen page would mislead: the strip waits for the screenshot. */}
      <div inert={!!shot} className="shrink-0">
        {places.row && (
          <BrowserTabStrip
            tabs={tabs}
            activeTab={state?.activeTab ?? null}
            onSelect={(tabId) => report(browsersClient.selectTab(browserId, tabId), 'Could not switch tabs')}
            onClose={(tabId) => report(browsersClient.closeTab(browserId, tabId), 'Could not close the tab')}
            onNew={() => void newTab()}
            fullScreen={fullScreen}
            onExitFullScreen={onToggleFullScreen}
          />
        )}
      </div>
      {/* The screenshot editor lies over the toolbar and the page while the native view is hidden. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Toolbar: history · address · page tools. Everything below it is covered by the native page view. */}
        <div ref={toolbar} className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
          <div className="flex items-center">
            <ToolbarButton aria-label="Back" disabled={!state?.canGoBack} onClick={() => report(browsersClient.back(browserId), 'Could not go back')}>
              <ChevronLeftIcon />
            </ToolbarButton>
            <ToolbarButton aria-label="Forward" disabled={!state?.canGoForward} onClick={() => report(browsersClient.forward(browserId), 'Could not go forward')}>
              <ChevronRightIcon />
            </ToolbarButton>
            <ToolbarButton aria-label="Reload" disabled={!hasPage} onClick={() => report(browsersClient.reload(browserId), 'Could not reload the page')}>
              <RotateCwIcon />
            </ToolbarButton>
          </div>
          <BrowserAddressBar
            // Each tab has its own address: switching tabs drops an unfinished edit.
            key={state?.activeTab ?? 'none'}
            className={cn('mx-1', places.addressFloor && 'min-w-24')}
            inputRef={address}
            url={state?.url ?? ''}
            title={state?.title ?? ''}
            loading={!!state?.loading}
            zoom={state?.zoom}
            onResetZoom={() => report(browsersClient.zoom(browserId, 'reset'), 'Could not reset the zoom')}
            onNavigate={(target, newTab) => open(target, !!newTab)}
            bookmarks={bookmarks}
            environments={environments}
            loadPages={loadPages}
            onForget={(url) => report(browsersClient.historyDelete(browserId, 'all', { url }), 'Could not forget the page')}
            onFocusChange={onAddressFocus}
            listAnchor={toolbar}
            trailingButtons={offer.kind !== 'none' && places.siteView ? 2 : 1}
            trailing={
              hasPage && /^https?:/i.test(state?.url ?? '') ? (
                <>
                <Popover open={!!starBookmark} onOpenChange={(o) => !o && setEditing(null)}>
                  <PopoverAnchor asChild>
                    <Button
                      variant="quiet"
                      size="icon-xs"
                      aria-label={pageBookmark ? 'Edit bookmark' : 'Bookmark this page'}
                      aria-pressed={!!pageBookmark}
                      onClick={() => void bookmarkPage()}
                    >
                      <StarIcon className={cn(pageBookmark && 'fill-current text-foreground')} />
                    </Button>
                  </PopoverAnchor>
                  <PopoverContent align="end" className="w-72">
                    {starBookmark && <BookmarkCard owner={bookmarkOwner} bookmark={starBookmark} onDone={() => setEditing(null)} />}
                  </PopoverContent>
                </Popover>
                {offer.kind !== 'none' && places.siteView && (
                  <ToolbarButton
                    variant="quiet"
                    size="icon-xs"
                    data-focus-part="site-view"
                    aria-pressed={offer.kind === 'remove'}
                    aria-label={offer.kind === 'remove' ? `A view of ${projectName}: remove` : 'Add as a view'}
                    tooltip={offer.kind === 'remove' ? `A view of ${projectName} · Remove` : 'Add as a view'}
                    onClick={() => toggleSiteView()}
                  >
                    {offer.kind === 'remove' ? <SiteViewOnIcon className="text-foreground" /> : <AddSiteViewIcon />}
                  </ToolbarButton>
                )}
                </>
              ) : undefined
            }
          />
          {extensions && extIdentity && (
            <ToolbarExtensions
              identity={extIdentity.name}
              state={extState}
              compact={!places.pinned}
              folded={!places.puzzle}
              adding={adding}
              driver={extensions.driver}
              actions={extensionActions}
              onStore={openStore}
              onTakeBack={extensions.onTakeBack}
              onShowChat={extensions.onShowChat}
            />
          )}
          {!places.row && (
            <ToolbarButton data-focus-part="new-tab" aria-label="New tab" onClick={() => void newTab()}>
              <PlusIcon />
            </ToolbarButton>
          )}
          {places.viewport && <BrowserViewportMenu {...viewport} />}
          <Separator orientation="vertical" className="mx-1 h-4 data-vertical:self-center" />
          <div className="flex items-center gap-0.5">
            {places.comment && (
              <ToolbarButton
                variant={picking ? 'secondary' : 'ghost'}
                data-focus-part="comment"
                aria-pressed={picking}
                aria-label="Comment on an element"
                tooltip={
                  picking
                    ? toolTip('Cancel comment', 'Stop picking (Esc)')
                    : toolTip(
                        'Comment',
                        busy
                          ? 'Stop the agent to comment on the page'
                          : recording
                            ? 'Stop recording to comment'
                            : shot
                              ? 'Finish the screenshot to comment'
                              : undefined,
                      )
                }
                shortcut={SHORTCUTS.commentElement.keys}
                disabled={commentOff}
                onClick={() => void togglePicking()}
              >
                {picking ? <XIcon /> : <MessageSquarePlusIcon />}
              </ToolbarButton>
            )}
            {places.screenshot && (
              <ToolbarButton
                variant={shot ? 'secondary' : 'ghost'}
                aria-pressed={!!shot}
                aria-label={shot ? 'Cancel the screenshot' : 'Take a screenshot'}
                tooltip={
                  shot
                    ? toolTip('Cancel screenshot', 'Esc')
                    : toolTip(
                        'Screenshot',
                        recording ? 'Stop recording to take a screenshot' : picking ? 'Finish commenting to take a screenshot' : undefined,
                      )
                }
                shortcut={shot ? undefined : SHORTCUTS.takeScreenshot.keys}
                disabled={shot ? false : !canShoot}
                onClick={() => (shot ? cancelScreenshot() : startScreenshot())}
              >
                {shotBusy ? (
                  <Spinner />
                ) : shot ? (
                  <XIcon />
                ) : (
                  <CameraIcon />
                )}
              </ToolbarButton>
            )}
            {recording ? (
              <ButtonGroup>
                <ToolbarButton
                  size="sm"
                  variant="destructive"
                  aria-label={recordingTo ? `Stop recording and add it to ${recordingTo.name}` : 'Stop recording'}
                  tooltip={`${recordingTo ? `Stop recording and add it to chat ${recordingTo.slot}` : 'Stop recording and attach it to your next message'} · ${plural(recording.steps, 'step')}${recording.issues ? `, ${plural(recording.issues, 'issue')}` : ''}`}
                  shortcut={SHORTCUTS.toggleRecording.keys}
                  disabled={recordBusy}
                  onClick={() => void toggleRecording()}
                >
                  {recordBusy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <span className="flex size-3.5 items-center justify-center" data-icon="inline-start">
                      <span className="size-2 animate-pulse rounded-full bg-current" />
                    </span>
                  )}
                  <span className="tabular-nums">{formatDuration(now - recording.startedAt)}</span>
                  {!compact && <span className="opacity-70">· {plural(recording.steps, 'step')}</span>}
                  {recordingTo && <ChatBadge slot={recordingTo.slot} />}
                </ToolbarButton>
                {targets && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="destructive" size="icon-sm" disabled={recordBusy} aria-label="Stop recording and pick the chat">
                        <ChevronDownIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <ChatTargetMenu targets={targets} driver={driver} onPick={(to) => void toggleRecording(to)} />
                  </DropdownMenu>
                )}
              </ButtonGroup>
            ) : (
              <ToolbarButton
                aria-label="Record"
                tooltip={toolTip(
                  'Record',
                  busy
                    ? 'Stop the agent to record'
                    : picking
                      ? 'Finish commenting to record'
                      : shot
                        ? 'Finish the screenshot to record'
                        : undefined,
                )}
                shortcut={SHORTCUTS.toggleRecording.keys}
                disabled={!hasPage || busy || recordBusy || picking || !!shot}
                onClick={() => void toggleRecording()}
              >
                {recordBusy ? (
                  <Spinner />
                ) : (
                  <CircleDotIcon />
                )}
              </ToolbarButton>
            )}
            <ToolbarButton
              size={errors || warnings ? 'sm' : 'icon-sm'}
              variant={devtoolsOpen ? 'secondary' : 'ghost'}
              aria-pressed={devtoolsOpen}
              aria-label={`${devtoolsOpen ? 'Close' : 'Open'} DevTools. ${consoleSummary}`}
              tooltip={toolTip(devtoolsOpen ? 'Close DevTools' : 'DevTools', consoleSummary)}
              shortcut={SHORTCUTS.toggleDevtools.keys}
              disabled={!hasPage}
              onClick={() => report(browsersClient.devtools(browserId, !devtoolsOpen), 'Could not show DevTools')}
            >
              <SquareTerminalIcon data-icon={errors || warnings ? 'inline-start' : undefined} />
              {errors > 0 && (
                <span className="flex items-center gap-0.5 text-destructive tabular-nums">
                  <CircleXIcon className="size-3" />
                  {errors}
                </span>
              )}
              {/* A narrow toolbar has room for one count, the errors'; the name and tooltip say both. */}
              {warnings > 0 && !(compact && errors > 0) && (
                <span className="flex items-center gap-0.5 text-warning tabular-nums">
                  <TriangleAlertIcon className="size-3" />
                  {warnings}
                </span>
              )}
            </ToolbarButton>
            {places.fullScreen && onToggleFullScreen && (
              <ToolbarButton
                data-focus-part="full-screen"
                aria-label="Full screen"
                tooltip="Full screen"
                shortcut={SHORTCUTS.browserFullScreen.keys}
                // Handed the focus as full screen ends: its tooltip would open and stay.
                onFocus={(e) => handingFocus.current && e.preventDefault()}
                onClick={onToggleFullScreen}
              >
                <Maximize2Icon />
              </ToolbarButton>
            )}
            {menu && (
              <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    data-focus-part="more"
                    data-extensions-anchor={places.puzzle ? undefined : ''}
                    aria-label={`${name}: more`}
                  >
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {compact && (
                    <>
                      <DropdownMenuItem disabled={commentOff} onSelect={() => void togglePicking()}>
                        {picking ? <XIcon /> : <MessageSquarePlusIcon />}
                        {picking ? 'Cancel comment' : 'Comment'}
                        <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.commentElement.keys)}</DropdownMenuShortcut>
                      </DropdownMenuItem>
                      <BrowserViewportSubmenu {...viewport} />
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {offer.kind !== 'none' && (
                    <>
                      <DropdownMenuItem onSelect={() => toggleSiteView()}>
                        {offer.kind === 'remove' ? <SiteViewOnIcon /> : <AddSiteViewIcon />}
                        {offer.kind === 'remove' ? 'Remove view' : 'Add as a view'}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                    <HistoryIcon />
                    History
                    <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.browserHistory.keys)}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={toggleBar}>
                    <BookmarkIcon />
                    {settings.bookmarksBar ? 'Hide bookmarks bar' : 'Show bookmarks bar'}
                    <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.toggleBookmarksBar.keys)}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  {!places.puzzle && extIdentity && (
                    <MoreMenuExtensions
                      identity={extIdentity.name}
                      state={extState}
                      driver={extensions?.driver}
                      actions={extensionActions}
                      onStore={openStore}
                      onTakeBack={() => extensions?.onTakeBack()}
                      onClose={() => setMoreOpen(false)}
                    />
                  )}
                  {moreExtensions === 'manage' && (
                    <DropdownMenuItem onSelect={extensionActions.manage}>
                      <PuzzleIcon />
                      Extensions…
                    </DropdownMenuItem>
                  )}
                  {moreExtensions === 'private' && (
                    <DropdownMenuItem disabled className="items-start">
                      <PuzzleIcon className="mt-0.5" />
                      <span className="flex flex-col gap-0.5">
                        Extensions
                        <span className="text-xs text-muted-foreground">A Private browser has none: it keeps nothing. They live on an identity.</span>
                      </span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!hasPage} onSelect={openFind}>
                    <SearchIcon />
                    Find in page
                    <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.find.keys)}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!hasPage} onSelect={() => report(browsersClient.print(browserId), 'Could not print the page')}>
                    <PrinterIcon />
                    Print…
                    <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.printPage.keys)}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  {onToggleFullScreen && (
                    <DropdownMenuItem onSelect={onToggleFullScreen}>
                      {fullScreen ? <Minimize2Icon /> : <Maximize2Icon />}
                      {fullScreen ? 'Exit full screen' : 'Full screen'}
                      <DropdownMenuShortcut>{shortcutLabel(SHORTCUTS.browserFullScreen.keys)}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  {menu}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {banner}
        {extensions && (
          <ExtensionRows
            browserId={browserId}
            identityName={identityName}
            iconOf={(id) => extState?.items.find((i) => i.id === id)?.icon}
            compact={compact}
            openIn={extensions.openIn}
            onOpenPopup={(id) => {
              const item = extState?.items.find((i) => i.id === id)
              if (item) openPopup(item)
            }}
            // The same token tries again (main keeps it after a failure it can retry): no second question. A new
            // failure comes back as its row; only a token gone is said here.
            onRetry={(row) =>
              void browserExtensionsClient.install(row.token).catch((err) => /no longer waiting/.test(errorMessage(err)) && setError(errorMessage(err)))
            }
          />
        )}
        {barShown && (
          <BrowserBookmarksBar
            owner={bookmarkOwner}
            bookmarks={bookmarks}
            favicons={favicons}
            editing={editing?.at === 'bar' ? editing.id : null}
            onEdit={(id) => setEditing(id ? { id, at: 'bar' } : null)}
            onOpen={(url, newTab) => open(url, newTab)}
            onHide={toggleBar}
          />
        )}
        {/* Mode and notice rows: only while something needs the user's attention. The pick row takes find's place. */}
        {findShown && find && (
          <BrowserFindBar
            key={state?.activeTab ?? 'none'}
            find={find}
            inputRef={findField}
            onSearch={(query) => report(browsersClient.find(browserId, { query }), 'Could not search the page')}
            onStep={(query, step) => report(browsersClient.find(browserId, { query, step }), 'Could not search the page')}
            onClose={() => void browsersClient.find(browserId, null).catch(ignore)}
          />
        )}
        {picking && (
          <div className="flex h-8 shrink-0 items-center gap-2 border-b bg-accent px-3 text-xs text-accent-foreground">
            <MousePointerClickIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Click the element you want to comment on.</span>
            <Kbd>Esc</Kbd>
            <Button variant="ghost" size="xs" className="ml-auto" onClick={() => void capturesClient.cancelPick(browserId).catch(ignore)}>
              Cancel
            </Button>
          </div>
        )}
        {notice && noticeIn && !shot && (
          <RecordingSavedRow
            recording={notice.recording}
            chat={noticeTo}
            compact={compact}
            onView={() => {
              onViewCapture?.(notice.recording.id)
              clearRecordingNotice(browserId)
            }}
            onDismiss={() => clearRecordingNotice(browserId)}
          />
        )}
        {viewNotice && !shot && (
          <SiteViewRow
            notice={viewNotice}
            projectName={projectName}
            identityName={viewNoticeIdentity}
            compact={compact}
            onUndo={() => report(undoSiteView(browserId), 'Could not undo')}
            onDismiss={() => clearSiteViewNotice(browserId)}
          />
        )}
        {clipNotice && !shot && (
          <ClipFailedRow
            notice={clipNotice}
            compact={compact}
            canScreenshot={canShoot}
            onScreenshot={() => {
              clearClipNotice(browserId)
              startScreenshot()
            }}
            onDismiss={() => clearClipNotice(browserId)}
          />
        )}
        {!shot && errorRow}

        <ResizablePanelGroup
          orientation="vertical"
          className="min-h-0 flex-1"
          defaultLayout={split.defaultLayout}
          onLayoutChanged={split.onLayoutChanged}
        >
          <ResizablePanel id="page" minSize={120}>
            {/* A 2 px frame around the page carries the mode: red while recording, ring while picking or screenshotting, glowing while the agent uses it. */}
            <div
              className={cn(
                'flex size-full p-0.5 transition-colors',
                recording ? 'bg-destructive' : picking || shot ? 'bg-primary' : state?.agent ? 'animate-agent-glow bg-agent' : 'bg-transparent'
              )}
            >
              <div ref={slot} className="relative flex size-full items-center justify-center bg-background">
                {snapshot && <img src={snapshot} alt="" className="absolute inset-0 size-full" />}
                {!hasPage && (
                  <BrowserNewTabPage
                    browserId={browserId}
                    projectName={projectName}
                    environments={environments}
                    bookmarks={barShown ? [] : bookmarks}
                    onOpen={(url, newTab) => open(url, newTab)}
                    onEnterUrl={() => address.current?.focus()}
                  />
                )}
                {historyOpen && (
                  <BrowserHistoryView
                    browserId={browserId}
                    owner={owner}
                    project={project}
                    projectName={projectName}
                    container={rootEl}
                    onOpen={(url, newTab) => {
                      if (newTab) return open(url, true, true)
                      open(url, false)
                      setHistoryOpen(false)
                    }}
                    onClose={() => setHistoryOpen(false)}
                  />
                )}
              </div>
            </div>
          </ResizablePanel>
          {devtoolsOpen && (
            <>
              <ResizableHandle />
              {/* The DevTools view follows this slot like the page follows its own. */}
              <ResizablePanel id="devtools" defaultSize="40%" minSize={120} className="p-0.5">
                <div ref={devtoolsSlot} className="relative size-full bg-background">
                  {devtoolsSnapshot && <img src={devtoolsSnapshot} alt="" className="absolute inset-0 size-full" />}
                </div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
        {shot && (
          <ScreenshotEditor
            key={browserId}
            className="absolute inset-0 z-10"
            start={{ of: 'view', image: shot.image, cssWidth: shot.page.viewport.width, scroll: shot.page.scroll }}
            loadFullPage={() => capturesClient.fullPage(browserId)}
            notice={errorRow}
            chooseChat
            driver={driver}
            onSave={async (result, target) => {
              const to = target === undefined ? chatId : target
              const screenshot = await capturesClient.saveScreenshot(browserId, to, result)
              setCapture(null)
              delivered(screenshot, to)
            }}
            onCancel={cancelScreenshot}
            onError={setError}
          />
        )}
      </div>
      <AnnotationDialog
        pick={pick}
        driver={driver}
        onSave={async (feedback, target) => {
          const to = target === undefined ? chatId : target
          const comment = await capturesClient.saveComment(browserId, to, feedback)
          setPicked(null)
          delivered(comment, to)
        }}
        onCancel={() => {
          setPicked(null)
          void capturesClient.cancelPick(browserId).catch(ignore)
        }}
      />
    </section>
  )
}
