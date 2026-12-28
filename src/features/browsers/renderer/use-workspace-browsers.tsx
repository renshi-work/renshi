import { useEffect, useRef, useState, type ComponentProps } from 'react'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { registerFindHost, type FindCommand } from '../../find/renderer'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { isBrowserCommand, isBrowserRequest, type BrowserTool, type WorkspaceRequest } from '@/lib/workspace'
import { PRIVATE_BOOKMARKS, type BrowserKind, type BrowserState, type ExtensionId, type SessionBrowser, type SiteView } from '../shared'
import type { AddressFocus, BrowserPanel } from './BrowserPanel'
import type { PanelExtensions } from './extensions/ToolbarExtensions'
import { projectIdentities } from './identities'
import { BrowserMenuItems } from './BrowserMenuItems'
import { consentAnswered, consentsIn, queueConsent, type HeldConsent } from './extensions/consent-queue'
import {
  browserTabValue,
  inIdentityOrder,
  lastShownBrowser,
  rememberShownBrowser,
  sessionBrowsers,
  type BrowserChat,
  type WorkspaceBrowser as WorkspaceBrowserOf
} from './browsers'
import { browserExtensionsClient, browsersClient } from './client'
import {
  browserCommandEffect,
  browserFindEffect,
  browserRequestEffect,
  pickBrowser,
  type BrowserEffect
} from './strip'
import { report } from '@/lib/report'
import { removeSiteView, renameSiteView } from './site-view-actions'

/** A chat as the browsers read it (the session's ChatMeta is one), with whether its agent works. */
export interface StripChat extends BrowserChat {
  status: string
}

/** The session as the browsers read it (SessionData is one). */
export interface StripSession<C extends StripChat> {
  meta: { id: string; project: string; browsers?: SessionBrowser[]; chats: C[] }
  browsers?: Record<BrowserId, BrowserState | null>
}

/** What the workspace gives its browsers: the session, the browser its pills show and the ways out to the rest of the screen. */
export interface WorkspaceBrowsersOptions<C extends StripChat> {
  data: StripSession<C>
  /** The active chat: Open browser falls back to a browser it drives; captures go to it. */
  chatId: ChatId
  /** The chats a browser can be given to: open, with the browser tools. */
  drivers: C[]
  /** The project's display name (the history view's scope). */
  projectName: string
  /** The project's environments with a URL, the session's own first (the address bar, the bookmarks bar, the new-tab page). */
  environments: { name: string; url: string }[]
  /** The browser the workspace shows (its pill is the shown one), or null. */
  shownId: BrowserId | null
  /** Shows a browser: its pill, shown, and the workspace with it (a shortcut, a new browser, a link). */
  onShow: (id: BrowserId) => void
  /** Makes this chat the active one (a browser's "Show chat"). */
  onShowChat: (chatId: ChatId) => void
  /** Opens a Settings page (a browser's "Identity settings…"). */
  onSettings: (page: 'browser', target: string) => void
  /** Full screen for this browser, or out of it (the shortcut, the menu, the palette). */
  onFullScreen?: (id: BrowserId) => void
}

/**
 * The session's browsers in the workspace (CLAUDE.md here): in identity order, what they are doing (renaming,
 * closing), the requests waiting for the shown browser's panel, and the browser shortcuts and requests (`run`). The
 * browser shown is the workspace's (its pills): `shownId`. Render `WorkspaceBrowserDialogs`, `WorkspaceBrowserError`
 * and, while a browser shows, `BrowserPanel` with `panel`.
 */
export function useWorkspaceBrowsers<C extends StripChat>({
  data,
  chatId,
  drivers,
  projectName,
  environments,
  shownId,
  onShow,
  onShowChat,
  onSettings,
  onFullScreen
}: WorkspaceBrowsersOptions<C>) {
  type WorkspaceBrowser = WorkspaceBrowserOf<C>
  const { meta } = data
  const settings = useSettings()
  // The session's browsers in identity order (their pills' first order), and the one the workspace shows.
  const list = inIdentityOrder(sessionBrowsers(data, settings), settings, meta.project)
  const shown = list.find((b) => b.id === shownId) ?? null
  // The browser looked at last, for Open browser and a link's new tab.
  useEffect(() => {
    if (shownId) rememberShownBrowser(meta.id, shownId)
  }, [meta.id, shownId])
  const show = (id: BrowserId) => {
    rememberShownBrowser(meta.id, id)
    onShow(id)
  }
  // The browser whose name is being edited on its pill.
  const [renaming, setRenaming] = useState<BrowserId | null>(null)
  const startRename = (browser: WorkspaceBrowser) => setRenaming(browser.id)
  const [closing, setClosing] = useState<WorkspaceBrowser | null>(null)
  const [error, setError] = useState('')
  const act = (promise: Promise<unknown>) => {
    setError('')
    promise.catch((err) => setError(errorMessage(err)))
  }
  /** Opens a browser of the user's own (on `url` when given; named `name`, made unique; from site view `view`) and shows it. */
  const openNew = async (options: { kind: BrowserKind; identity?: string; url?: string; name?: string; view?: string }): Promise<BrowserId> => {
    const id = await browsersClient.open(meta.id, options)
    show(id)
    return id
  }
  const openPrivate = (url?: string) => openNew({ kind: 'private', url })
  // "Clear sign-ins" of an identity browser.
  const [clearing, setClearing] = useState<{ id: string; name: string } | null>(null)
  const clearSignIns = (browser: WorkspaceBrowser) => {
    const identity = settings.browserIdentities.find((i) => i.id === browser.meta.identity)
    if (identity) setClearing({ id: identity.id, name: identity.name })
  }
  /** × on a browser: at once, unless a chat's agent is acting in it. */
  const requestClose = (browser: WorkspaceBrowser) => {
    if (browser.driver?.status === 'running') setClosing(browser)
    else act(browsersClient.close(browser.id))
  }
  /** A link from a capture or a download: a new tab of the browser on screen (or shown last), else a new private browser. */
  const openInBrowser = (url: string) => {
    const target = shown ?? list.find((b) => b.id === lastShownBrowser(meta.id))
    if (!target) return void openPrivate(url)
    show(target.id)
    act(browsersClient.newTab(target.id, url))
  }
  const menu = (browser: WorkspaceBrowser, kind: 'dropdown' | 'context') => (
    <BrowserMenuItems
      menu={kind}
      driver={browser.driver}
      chats={drivers}
      onShowChat={onShowChat}
      onGive={(chatId) => act(browsersClient.setDriver(browser.id, chatId))}
      onTakeBack={() => act(browsersClient.setDriver(browser.id, null))}
      onRename={() => startRename(browser)}
      onClearSignIns={browser.meta.kind === 'identity' ? () => clearSignIns(browser) : undefined}
      onClose={() => requestClose(browser)}
    />
  )
  // Extensions: the store's "Add to Chrome" pressed in one of this session's browsers asks here (2b), and Remove… from
  // the toolbar's menus (4j); both inside the workspace.
  // One at a time, the others waiting behind it (`consent-queue.ts`): each is answered, none replaced.
  const [consents, setConsents] = useState<HeldConsent[]>([])
  const [removing, setRemoving] = useState<{ identity: { id: string; name: string }; extension: { id: ExtensionId; name: string } } | null>(null)
  const ours = useRef(new Set<BrowserId>())
  useEffect(() => {
    ours.current = new Set(list.map((b) => b.id))
  })
  const ask = (held: HeldConsent) => setConsents((queue) => queueConsent(queue, held))
  useEffect(
    () => browserExtensionsClient.on('consent', (held) => ours.current.has(held.browserId) && setConsents((queue) => queueConsent(queue, { ...held, storePage: true }))),
    []
  )
  // One pressed while this session was not on screen: main held it, asked once its browser is here. One of a browser
  // closed meanwhile leaves the queue (main refused it).
  const browserIds = list.map((b) => b.id).join(' ')
  useEffect(() => {
    let gone = false
    setConsents((queue) => consentsIn(queue, ours.current))
    void browserExtensionsClient.consents().then((held) => {
      if (!gone)
        setConsents((queue) =>
          held
            .filter((c) => ours.current.has(c.browserId))
            .map((c): HeldConsent => ({ ...c, storePage: true }))
            .reduce(queueConsent, queue)
        )
    }, () => {})
    return () => {
      gone = true
    }
  }, [browserIds])
  const consenting = consents.find((c) => list.some((b) => b.id === c.browserId))?.prepared ?? null
  /** What the shown browser's panel needs of its identity's extensions (none on a Private one: it says why). */
  const extensionsOf = (browser: WorkspaceBrowser): PanelExtensions => {
    const found = browser.kind === 'identity' && !browser.meta.legacyPartition ? settings.browserIdentities.find((i) => i.id === browser.meta.identity) : undefined
    const identity = found ? { id: found.id, name: found.name } : null
    return {
      identity,
      driver: browser.driver && { id: browser.driver.id, slot: browser.driver.slot },
      onTakeBack: () => act(browsersClient.setDriver(browser.id, null)),
      onShowChat,
      onManage: () => onSettings('browser', `identity:${identity?.id ?? ''}`),
      onRemove: (extension) => identity && setRemoving({ identity, extension }),
      onConsent: (prepared) => ask({ browserId: browser.id, prepared }),
      openIn: {
        project: meta.project,
        identities: projectIdentities(settings, meta.project).map(({ identity }) => ({ id: identity.id, name: identity.name })),
        onOpen: (identity, url) => act(openNew({ kind: 'identity', identity, url }))
      }
    }
  }
  const [focusAddress, setFocusAddress] = useState<AddressFocus>({ count: 0 })
  /** The browser find in page was asked for (⌘F, ⌘G with no search, the palette), until its panel opens it. */
  const [findFor, setFindFor] = useState<BrowserId | null>(null)
  // The browser a tool's shortcut or the palette asked for (Comment, Screenshot, Record), until its panel starts it.
  const [toolFor, setToolFor] = useState<{ browser: BrowserId; tool: BrowserTool } | null>(null)
  // ⌘Y / ⌘D (and the palette) asked the browser to open History or bookmark its page (it may mount first).
  const [historyFor, setHistoryFor] = useState<BrowserId | null>(null)
  const [bookmarkFor, setBookmarkFor] = useState<BrowserId | null>(null)
  // The palette asked the browser to add its page as a view.
  const [siteViewFor, setSiteViewFor] = useState<BrowserId | null>(null)
  /** A site view clicked: a new browser on its identity at its address, named after it ("Tidemail 2" the second time). */
  const openView = (view: SiteView) => act(openNew({ kind: 'identity', identity: view.identity, url: view.url, name: view.name, view: view.id }))

  /** Carries out what `strip.ts` decided, in order. */
  const apply = async (effects: BrowserEffect[]) => {
    for (const effect of effects) {
      switch (effect.type) {
        case 'open-private': {
          const id = await openPrivate()
          if (effect.then === 'focus-address') setFocusAddress((f) => ({ count: f.count + 1 }))
          if (effect.then === 'devtools') report(browsersClient.devtools(id, true), 'Could not show DevTools')
          break
        }
        case 'show':
          show(effect.id)
          break
        case 'new-tab':
          if (effect.focus) report(browsersClient.newTab(effect.id).then((tab) => setFocusAddress((f) => ({ count: f.count + 1, tab }))), 'Could not open a tab')
          else report(browsersClient.newTab(effect.id, effect.url), 'Could not open a tab')
          break
        case 'devtools':
          report(browsersClient.devtools(effect.id, effect.open), 'Could not show DevTools')
          break
        case 'close-tab':
          report(browsersClient.closeTab(effect.id, effect.tab), 'Could not close the tab')
          break
        case 'select-tab':
          report(browsersClient.selectTab(effect.id, effect.tab), 'Could not switch tabs')
          break
        case 'print':
          report(browsersClient.print(effect.id), 'Could not print the page')
          break
        case 'reload':
          report(browsersClient.reload(effect.id), 'Could not reload the page')
          break
        case 'focus-address':
          setFocusAddress((f) => ({ count: f.count + 1 }))
          break
        case 'find':
          setFindFor(effect.id)
          break
        case 'history':
          setHistoryFor(effect.id)
          break
        case 'bookmark':
          setBookmarkFor(effect.id)
          break
        case 'site-view':
          setSiteViewFor(effect.id)
          break
        case 'open-view': {
          const view = settings.projects[meta.project]?.siteViews?.find((v) => v.id === effect.view)
          if (view) openView(view)
          break
        }
        case 'tool':
          setToolFor({ browser: effect.id, tool: effect.tool })
          break
        case 'find-step':
          report(browsersClient.find(effect.id, { query: effect.query, step: effect.step }), 'Could not search the page')
          break
        case 'full-screen':
          onFullScreen?.(effect.id)
          break
      }
    }
  }
  const targets = () => ({ shown, picked: pickBrowser(list, lastShownBrowser(meta.id), chatId) })
  /** A browser shortcut or request posted to the workspace; false when it is not the browsers'. */
  const run = (request: WorkspaceRequest): boolean => {
    if (request.kind === 'command') {
      if (!isBrowserCommand(request.command)) return false
      void apply(browserCommandEffect(request.command, targets()))
      return true
    }
    if (!isBrowserRequest(request)) return false
    void apply(browserRequestEffect(request, targets()))
    return true
  }

  // The find commands while a browser is on screen (App gives them to the find host on screen, features/find). The
  // host lives longer than a render; route its commands to this render's handler so they see current state.
  const runFind = (command: FindCommand) => void apply(browserFindEffect(command, shown))
  const browserFind = useRef(runFind)
  useEffect(() => {
    browserFind.current = runFind
  })
  const shownBrowser = shown?.id
  useEffect(() => {
    if (!shownBrowser) return
    return registerFindHost({ command: (c) => browserFind.current(c) }, 'workspace')
  }, [shownBrowser])

  /** The shown browser's panel: spread on `BrowserPanel` (keyed by `browserId`). */
  const panel: ComponentProps<typeof BrowserPanel> | null = shown && {
    sessionId: meta.id,
    browserId: shown.id,
    name: shown.name,
    chatId,
    state: shown.state,
    busy: shown.driver?.status === 'running',
    menu: menu(shown, 'dropdown'),
    focusAddress,
    findRequested: findFor === shown.id,
    onFindRequestHandled: () => setFindFor(null),
    toolRequested: toolFor?.browser === shown.id ? toolFor.tool : undefined,
    onToolRequestHandled: () => setToolFor(null),
    driver: shown.driver?.id,
    project: meta.project,
    projectName,
    environments,
    owner: shown.kind === 'identity' ? shown.groupName : null,
    bookmarkOwner: (shown.kind === 'identity' && shown.meta.identity) || PRIVATE_BOOKMARKS,
    historyRequested: historyFor === shown.id,
    onHistoryRequestHandled: () => setHistoryFor(null),
    bookmarkRequested: bookmarkFor === shown.id,
    onBookmarkRequestHandled: () => setBookmarkFor(null),
    identity: (shown.kind === 'identity' && shown.meta.identity) || undefined,
    siteViewRequested: siteViewFor === shown.id,
    onSiteViewRequestHandled: () => setSiteViewFor(null),
    extensions: extensionsOf(shown)
  }

  return {
    project: meta.project,
    list,
    shown,
    /** The Tabs value of the shown browser's panel, or null when no browser shows. */
    tabValue: shown ? browserTabValue(shown.id) : null,
    show,
    run,
    openInBrowser,
    panel,
    // The pills' own (WorkspacePills, WorkspaceBrowserDialogs).
    renaming,
    startRename,
    stopRename: () => setRenaming(null),
    rename: (browser: WorkspaceBrowser, name: string) => act(browsersClient.rename(browser.id, name)),
    menu,
    openNew: (options: { kind: BrowserKind; identity?: string }) => act(openNew(options)),
    // The project's site views, from the workspace's rows.
    openView,
    renameView: (view: SiteView, name: string) => act(renameSiteView(meta.project, view.id, name)),
    /** Remove view: the row of the browser on screen (`onScreen`: the workspace shows) offers it back; else it just goes. */
    removeView: (view: SiteView, onScreen: boolean) =>
      act(removeSiteView(meta.project, view, shown && onScreen ? { browserId: shown.id, url: shown.state?.url ?? '' } : undefined)),
    requestClose,
    identitySettings: (identity: string) => onSettings('browser', `identity:${identity}`),
    closing,
    stopClosing: () => setClosing(null),
    clearing,
    stopClearing: () => setClearing(null),
    consenting,
    stopConsenting: () => {
      const token = consenting?.token
      if (token) setConsents((queue) => consentAnswered(queue, token))
    },
    removing,
    stopRemoving: () => setRemoving(null),
    error,
    dismissError: () => setError('')
  }
}

export type WorkspaceBrowsers<C extends StripChat = StripChat> = ReturnType<typeof useWorkspaceBrowsers<C>>
