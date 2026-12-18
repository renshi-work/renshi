import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { FindCommand } from '../../find/shared'
import type { BrowserTool, WorkspaceCommand, WorkspaceRequest } from '@/lib/workspace'
import type { BrowserState } from '../shared'

/**
 * The workspace browsers' decisions, pure (CLAUDE.md here): which browser a shortcut or a request acts on, and what it
 * does to it. `useWorkspaceBrowsers` carries the effects out.
 */

/** The browser "Open browser" brings up: the one looked at last, else one the active chat drives, else the first. */
export function pickBrowser<B extends { id: BrowserId; driver?: { id: ChatId } }>(browsers: B[], lastShown: BrowserId | undefined, chat: ChatId): B | undefined {
  return browsers.find((b) => b.id === lastShown) ?? browsers.find((b) => b.driver?.id === chat) ?? browsers[0]
}

/** One thing to do to a browser; carried out in order. */
export type BrowserEffect =
  /** Opens a Private browser of the user's (shown), then focuses its address bar or opens DevTools. */
  | { type: 'open-private'; then?: 'focus-address' | 'devtools' }
  /** Shows the browser's pill, opening the workspace with it. */
  | { type: 'show'; id: BrowserId }
  /** A new page tab (on `url`), the address bar focused once it is there when `focus`. */
  | { type: 'new-tab'; id: BrowserId; url?: string; focus?: boolean }
  | { type: 'devtools'; id: BrowserId; open: boolean }
  | { type: 'close-tab'; id: BrowserId; tab: string }
  | { type: 'select-tab'; id: BrowserId; tab: string }
  | { type: 'print'; id: BrowserId }
  | { type: 'reload'; id: BrowserId }
  /** The panel's address bar takes the caret. */
  | { type: 'focus-address' }
  /** Asks the browser's panel to open find, History, the bookmark card or a tool (it may mount first). */
  | { type: 'find'; id: BrowserId }
  | { type: 'history'; id: BrowserId }
  | { type: 'bookmark'; id: BrowserId }
  /** Asks the browser's panel to add its page as a view of the project. */
  | { type: 'site-view'; id: BrowserId }
  /** Opens a new browser on a site view of the project (`SiteView.id`), shown. */
  | { type: 'open-view'; view: string }
  | { type: 'tool'; id: BrowserId; tool: BrowserTool }
  | { type: 'find-step'; id: BrowserId; query: string; step: 'next' | 'previous' }
  /** The browser enters full screen, or leaves it (the workspace's `onFullScreen`). */
  | { type: 'full-screen'; id: BrowserId }

type Target = { id: BrowserId; state: BrowserState | null }

/** The browser commands of the menu (`WORKSPACE_COMMANDS`): they act on the browser on screen, else the picked one. */
export type BrowserCommand = Exclude<WorkspaceCommand, { type: 'show-workspace-tab' | 'toggle-list-layout' | 'toggle-terminal' | 'run' }>

const BROWSER_COMMANDS: readonly BrowserCommand['type'][] = [
  'show-browser',
  'new-browser-tab',
  'toggle-devtools',
  'close-browser-tab',
  'cycle-browser-tab',
  'print-page',
  'browser-history',
  'focus-address',
  'bookmark-page',
  'browser-full-screen'
]
export const isBrowserCommand = (command: WorkspaceCommand): command is BrowserCommand => (BROWSER_COMMANDS as readonly string[]).includes(command.type)

/**
 * A browser shortcut: Open browser, and the page ones, which open the browser first (⌘T, DevTools) or only act on one
 * on screen (⌘W, ⌥⌘←/→, ⌘P, ⌘Y, ⌘L, ⌘D). `picked`: `pickBrowser`'s, for when none is on screen.
 */
export function browserCommandEffect(command: BrowserCommand, { shown, picked }: { shown: Target | null; picked: Target | undefined }): BrowserEffect[] {
  const target = shown ?? picked
  if (!target) {
    // No browser yet: Open browser, New tab and DevTools open a private one.
    if (command.type === 'show-browser') return [{ type: 'open-private' }]
    if (command.type === 'new-browser-tab') return [{ type: 'open-private', then: 'focus-address' }]
    if (command.type === 'toggle-devtools') return [{ type: 'open-private', then: 'devtools' }]
    return []
  }
  const show: BrowserEffect[] = [{ type: 'show', id: target.id }]
  const state = target.state
  switch (command.type) {
    case 'show-browser':
      return show
    case 'new-browser-tab':
      return [...show, { type: 'new-tab', id: target.id, focus: true }]
    case 'toggle-devtools':
      // From another tab, show the browser with DevTools open rather than closing them out of sight.
      return [...show, { type: 'devtools', id: target.id, open: !shown || !state?.devtools }]
    case 'close-browser-tab':
      return shown && state?.activeTab ? [{ type: 'close-tab', id: target.id, tab: state.activeTab }] : []
    // Print acts on the browser on screen only (the menu hides it otherwise); so do History, Open location and Bookmark.
    case 'print-page':
      return shown && state?.url ? [{ type: 'print', id: target.id }] : []
    case 'browser-history':
      return shown ? [{ type: 'history', id: shown.id }] : []
    case 'focus-address':
      return shown ? [{ type: 'focus-address' }] : []
    case 'bookmark-page':
      return shown && state?.url ? [{ type: 'bookmark', id: shown.id }] : []
    // Like ⌘W: only the browser on screen (the menu's item is there only then).
    case 'browser-full-screen':
      return shown ? [{ type: 'full-screen', id: shown.id }] : []
    case 'cycle-browser-tab': {
      if (!shown || !state || state.tabs.length < 2) return []
      const at = state.tabs.findIndex((t) => t.id === state.activeTab)
      const next = state.tabs[(at + command.offset + state.tabs.length) % state.tabs.length]
      return [{ type: 'select-tab', id: target.id, tab: next.id }]
    }
  }
}

/** The session requests about browsers (the palette, a tool's shortcut, a ⌘-clicked link). */
export type BrowserRequest = Extract<
  WorkspaceRequest,
  {
    kind:
      | 'show-browser'
      | 'reload-browser'
      | 'find-in-page'
      | 'print-page'
      | 'browser-history'
      | 'bookmark-page'
      | 'add-site-view'
      | 'open-site-view'
      | 'browser-tool'
      | 'browser-full-screen'
  }
>

const BROWSER_REQUESTS: readonly BrowserRequest['kind'][] = [
  'show-browser',
  'reload-browser',
  'find-in-page',
  'print-page',
  'browser-history',
  'bookmark-page',
  'add-site-view',
  'open-site-view',
  'browser-tool',
  'browser-full-screen'
]
export const isBrowserRequest = (request: WorkspaceRequest): request is BrowserRequest => (BROWSER_REQUESTS as readonly string[]).includes(request.kind)

/**
 * A browser request: `show-browser` shows its browser (a link adds a tab on its URL); the palette's (and a tool's
 * shortcut) act on the browser on screen, or the one looked at last, shown.
 */
export function browserRequestEffect(request: BrowserRequest, { shown, picked }: { shown: Target | null; picked: Target | undefined }): BrowserEffect[] {
  if (request.kind === 'show-browser') {
    return [{ type: 'show', id: request.id }, ...(request.url ? [{ type: 'new-tab' as const, id: request.id, url: request.url }] : [])]
  }
  // A site view opens a browser of its own, whatever is on screen.
  if (request.kind === 'open-site-view') return [{ type: 'open-view', view: request.id }]
  const target = shown ?? picked
  if (!target) return []
  const show: BrowserEffect[] = [{ type: 'show', id: target.id }]
  switch (request.kind) {
    case 'reload-browser':
      return [...show, { type: 'reload', id: target.id }]
    case 'find-in-page':
      return [...show, { type: 'find', id: target.id }]
    case 'print-page':
      return [...show, { type: 'print', id: target.id }]
    case 'browser-history':
      return [...show, { type: 'history', id: target.id }]
    case 'bookmark-page':
      return target.state?.url ? [...show, { type: 'bookmark', id: target.id }] : show
    // The palette lists it while a browser is on screen: that one's page (its panel checks it can be a view).
    case 'add-site-view':
      return shown && target.state?.url ? [{ type: 'site-view', id: target.id }] : []
    case 'browser-tool':
      return [...show, { type: 'tool', id: target.id, tool: request.tool }]
    case 'browser-full-screen':
      return [...show, { type: 'full-screen', id: target.id }]
  }
}

/** The find commands while a browser is on screen (the find host it registers): Chromium's find. */
export function browserFindEffect(command: FindCommand, shown: Target | null): BrowserEffect[] {
  if (!shown) return []
  if (command.type === 'find') return [{ type: 'find', id: shown.id }]
  if (command.type !== 'find-step') return []
  const query = shown.state?.find?.query
  if (query) return [{ type: 'find-step', id: shown.id, query, step: command.offset > 0 ? 'next' : 'previous' }]
  return [{ type: 'find', id: shown.id }]
}

/** What may want an Esc before full screen does: the browser panel's state when it was pressed. */
export interface EscapeContext {
  /** Something already took it (the find bar, the screenshot editor, a menu). */
  defaultPrevented: boolean
  /** A menu, dialog or popover is open (core's `useOverlayOpen`). */
  overlay: boolean
  /** The focus is in a text field (the address bar, find): Esc is the field's. */
  textField: boolean
  picking: boolean
  shot: boolean
  history: boolean
}

/** Esc leaves full screen only when nothing else wants it. With the focus in the page the renderer never sees it. */
export function escapeLeavesFullScreen(c: EscapeContext): boolean {
  return !c.defaultPrevented && !c.overlay && !c.textField && !c.picking && !c.shot && !c.history
}
