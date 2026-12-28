import type { AppCommand } from '../../../shared/core/commands'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { SessionMeta, SessionStatus } from '../../../shared/core/sessions'
import type { FindCommand } from '../../../features/find/shared'
import type { FeedbackEntry } from '../../../shared/core/feedback'
import type { browsersClient } from '../../../features/browsers/renderer'
import type { openInClient } from '../../../features/open-in/renderer'
import type { chatsClient, settingsClient, systemClient } from '@/lib/clients'
import { isChatCommand, isWorkspaceCommand, type SessionRequest } from '@/lib/workspace'
import type { SessionAction } from '@/sidebar/SessionMenuItems'

/** Where a command came from: the main process (a menu item, its shortcut, a notification's click) or the palette (⌘K). */
export type CommandOrigin = 'menu' | 'palette'

/** The palette's own commands, which no menu item sends. */
export type PaletteOnly =
  | { type: 'notifications' }
  | { type: 'routines' }
  /** The new session page with the skill that makes a routine in its box. */
  | { type: 'new-routine' }
  /** An installed app, full screen at its home. */
  | { type: 'open-app'; installation: string }
  | { type: 'toggle-theme' }
  | { type: 'refresh-agents' }
  | { type: 'session-action'; action: SessionAction; session: SessionMeta }
  /** Text for the active chat's composer ("Draft test cases"); `append`: after what is written there, never in its place. */
  | { type: 'compose'; text: string; append?: true }
  /** The new session page with `text` written in its box, not sent. */
  | { type: 'new-session-with'; text: string }
  /** Another open chat of the session on screen. */
  | { type: 'show-chat'; chatId: ChatId }
  /** The Terminal, or an app's view (its workspace tab's value), shown in the workspace. */
  | { type: 'open-terminal' }
  | { type: 'open-view'; value: string }
  /** A site view of the project in a new browser; the page on screen added as one. */
  | { type: 'open-site-view'; id: string }
  | { type: 'add-site-view' }
  | { type: 'open-artifact'; id: string }
  | { type: 'reload-page' }
  | { type: 'find-in-page' }
  /** One of the commands an app's page declared (`useCommands`): its place (the window's command store's) runs it. */
  | { type: 'app-command'; place: string; id: string; group?: string }
  /** Renshi's sheet of the page's keys, as its `?` opens it. */
  | { type: 'app-shortcuts'; place: string }

/** What the palette runs: the menu's commands (with the optional fields only it fills) and its own. */
export type PaletteCommand = AppCommand | PaletteOnly

/** The focused TipTap editor, as Edit › Undo / Redo needs it. */
export interface HistoryEditor {
  isDestroyed: boolean
  isEditable: boolean
  undo(): void
  redo(): void
}

/**
 * What dispatch reads and does, implemented by App and rebuilt each render (App keeps the latest in a ref, so a command
 * arriving through the long-lived subscription sees the current state).
 */
export interface CommandPorts {
  /** The session open (null on any screen without one). */
  activeId: string | null
  /** The session's screen is the one shown. */
  onSessionScreen: boolean
  /** A chat's message box is on screen: the session's, or the new session page's draft (the dictate key's). */
  composerOnScreen: boolean
  /** The session's active chat. */
  chat: { id: ChatId; status: SessionStatus } | null
  /** The setup gate is up (git or an agent missing) or the onboarding shows. */
  gated: boolean
  sidebarOpen: boolean
  /** The theme on screen is dark. */
  dark: boolean
  bookmarksBar: boolean
  /** The browser whose panel holds the focus. */
  focusedBrowser(): BrowserId | undefined
  focusedEditor(): HistoryEditor | undefined
  /** Edit › Undo / Redo to the app's page holding the focus: false when none does. */
  appHistory(action: 'undo' | 'redo'): boolean
  /** ⌘B / ⌘J to the app page that claims them (a mail editor's bold, Ask agent): false when none does. */
  appEditorKey(command: AppCommand): boolean
  /** ⌘← / ⌘→ are not the chats' now: the focused field holds text, and its caret moved; or a dialog is open. */
  keepsArrow(offset: 1 | -1): boolean

  /** The new session page of `project`; without one, the project is asked when there are several. */
  newSession(project?: string): void
  /** The same, `text` written in its composer. */
  newSessionWith(text: string): void
  open(id: string, chatId?: ChatId): void
  /** The previous / next session of the sidebar's order. */
  step(delta: 1 | -1): void
  goToSession(index: number): void
  showSettings(page?: string, target?: string): void
  /** The Notifications screen, on notification `id` if given. */
  showNotifications(id?: string): void
  showRoutines(): void
  newRoutine(): void
  showApp(installation: string): void
  /** Runs command `id` of the app's page in `place` (features/apps' command store). */
  runAppCommand(place: string, id: string, group?: string): void
  /** The `?` sheet of the app's page in `place`. */
  showAppShortcuts(place: string): void
  /** `page`: the keyboard was in a browser's page. */
  togglePalette(page?: true): void
  setSidebar(open: boolean): void
  /** The sidebar shown, the cursor in its search field. */
  searchSessions(): void
  /** Add project folder… */
  addProject(): void
  cloneRepo(): void
  sessionAction(action: SessionAction, session: SessionMeta): void
  exportReport(sessionId: string): void
  /** Send feedback, opened from `entry` (a capture of the window first), about `error` if given. */
  openFeedback(entry: FeedbackEntry, error?: string): void
  setTheme(theme: 'light' | 'dark'): void
  refreshAgents(): void
  /** features/files: the open file on screen that is saved by hand. */
  saveFile(): void
  /** features/find: the find host on screen, and the find row's claim on Undo / Redo (`forwardToFind`). */
  find: { command(command: FindCommand): void; forward(action: 'undo' | 'redo'): boolean }
  /** Something for the open session's screen to do: posted on the session channel to the active session (ADR 0005). */
  post(request: SessionRequest): void
  clients: {
    chats: Pick<typeof chatsClient, 'interrupt'>
    openIn: Pick<typeof openInClient, 'open'>
    browsers: Pick<typeof browsersClient, 'zoom'>
    system: Pick<typeof systemClient, 'zoomApp' | 'editHistory'>
    settings: Pick<typeof settingsClient, 'apply'>
  }
}

const BROWSER_TOOLS = { 'take-screenshot': 'screenshot', 'comment-element': 'comment', 'toggle-recording': 'record' } as const

/**
 * Runs a command. Where the menu and the palette differ, the case says so on `origin`; the menu's commands the
 * session's screen runs itself (its chats, workspace tabs, terminal, browsers) are posted to it as they are. The origin
 * table is `dispatch.test.ts`.
 */
export function dispatch(command: PaletteCommand, origin: CommandOrigin, p: CommandPorts): void {
  const menu = origin === 'menu'
  // A key the focused app page claims (features/apps `editorKeys`): its menu item is hidden, should it still fire.
  if (menu && p.appEditorKey(command as AppCommand)) return
  // ⌘← / ⌘→ (macOS) stay the caret's in a text field that holds text.
  if (command.type === 'cycle-chat' && command.arrow) {
    if (!p.keepsArrow(command.offset)) p.post({ kind: 'chat', command: { type: 'cycle-chat', offset: command.offset } })
    return
  }
  // The zoom keys with no page focused: the browser whose panel has focus, else the app (src/main/shell/menu.ts).
  if (command.type === 'zoom') {
    const id = p.focusedBrowser()
    return void (id ? p.clients.browsers.zoom(id, command.direction) : p.clients.system.zoomApp(command.direction))
  }
  // Edit › Undo / Redo: a replacement's, right after it, from the find row's fields; else the app page's holding the
  // focus (its ⌘Z handlers, else its field's own); else the focused editor's; else the focused field's own (main's
  // webContents.undo, what the menu role did).
  if (command.type === 'edit-history') {
    if (p.find.forward(command.action) || p.appHistory(command.action)) return
    const editor = p.focusedEditor()
    if (!editor || editor.isDestroyed) return void p.clients.system.editHistory(command.action)
    if (editor.isEditable) editor[command.action]()
    return
  }
  // The session's own commands from the menu go to its screen as they are, never gated: the chat pane (SessionView)
  // runs the chat ones, the workspace (WorkspacePanel) the others (the browser on screen only; ⌥⌘W and ⌥⌘L in a find
  // field are its options).
  // The dictate key: the active chat's message box, the new session page's too, only while it is on screen (its press
  // and release come from main wherever the keyboard is, a browser's page included). Ungated, as the chat's commands.
  if (command.type === 'dictate') return void (p.composerOnScreen && p.post({ kind: 'chat', command }))
  if (menu && isChatCommand(command)) return p.post({ kind: 'chat', command })
  if (menu && isWorkspaceCommand(command)) return p.post({ kind: 'command', command })
  // The setup gate holds the menu's other commands but Settings and Send feedback (the palette is not gated).
  if (menu && p.gated && command.type !== 'settings' && command.type !== 'send-feedback') return
  switch (command.type) {
    // The browser on screen, else the document on screen, else Settings' search (features/find).
    case 'find':
    case 'find-step':
    case 'find-use-selection':
      return p.find.command(command)
    case 'save-file':
      return p.saveFile()
    case 'new-session':
      return p.newSession(command.project)
    case 'palette':
      return p.togglePalette(command.page)
    case 'toggle-sidebar':
      return p.setSidebar(!p.sidebarOpen)
    case 'search-sessions':
      return p.searchSessions()
    case 'settings':
      return p.showSettings(command.page, command.target)
    case 'export-report':
      return void (p.activeId && p.exportReport(p.activeId))
    case 'send-feedback':
      return p.openFeedback(command.entry, command.error)
    case 'open-in':
      return void (p.activeId && p.clients.openIn.open(p.activeId, command.appId))
    // The menu stops a running chat only; the palette (which lists it while the session runs) asks the chat whatever.
    case 'stop-agent':
      return void (p.chat && (!menu || p.chat.status === 'running') && p.clients.chats.interrupt(p.chat.id))
    case 'previous-session':
      return p.step(-1)
    case 'next-session':
      return p.step(1)
    case 'go-to-session':
      return p.goToSession(command.index)
    case 'open-session':
      return p.open(command.sessionId, command.chatId)
    case 'open-notification':
      return p.showNotifications(command.id)
    case 'notifications':
      return p.showNotifications()
    case 'routines':
      return p.showRoutines()
    case 'new-routine':
      return p.newRoutine()
    case 'open-app':
      return p.showApp(command.installation)
    case 'add-project':
      return p.addProject()
    case 'clone-repo':
      return p.cloneRepo()
    case 'toggle-theme':
      return p.setTheme(p.dark ? 'light' : 'dark')
    case 'refresh-agents':
      return p.refreshAgents()
    case 'session-action':
      return p.sessionAction(command.action, command.session)
    case 'toggle-bookmarks-bar':
      return void p.clients.settings.apply({ type: 'preference', key: 'bookmarksBar', value: !p.bookmarksBar })
    // Comment, Screenshot, Record in the browser on screen, else the one looked at last: from the menu only on the
    // session's screen; the palette (which lists them with a session open) always.
    case 'take-screenshot':
    case 'comment-element':
    case 'toggle-recording':
      return void ((!menu || p.onSessionScreen) && p.post({ kind: 'browser-tool', tool: BROWSER_TOOLS[command.type] }))
    // The palette's (the menu's were posted as commands above): the browser on screen, else the one looked at last, shown.
    case 'print-page':
    case 'browser-history':
    case 'bookmark-page':
    case 'browser-full-screen':
      return p.post({ kind: command.type })
    // The palette's tab and layout requests (no find-field check, unlike the menu's ⌥⌘L).
    case 'show-workspace-tab':
      return p.post({ kind: 'show-tab', tab: command.tab })
    case 'toggle-list-layout':
      return p.post({ kind: 'toggle-list-layout' })
    // The palette's chat commands, run by the chat pane like the menu's.
    case 'new-chat':
    case 'close-chat':
    case 'cycle-chat':
    case 'reopen-chat':
    case 'go-to-turn':
    case 'step-turn':
    case 'copy-last-answer':
    case 'branch-last-answer':
      return p.post({ kind: 'chat', command })
    case 'reload-page':
      return p.post({ kind: 'reload-browser' })
    case 'open-site-view':
      return p.post({ kind: 'open-site-view', id: command.id })
    case 'add-site-view':
      return p.post({ kind: 'add-site-view' })
    case 'find-in-page':
      return p.post({ kind: 'find-in-page' })
    case 'app-command':
      return p.runAppCommand(command.place, command.id, command.group)
    case 'app-shortcuts':
      return p.showAppShortcuts(command.place)
    case 'compose':
      return p.post({ kind: 'compose', text: command.text, ...(command.append && { append: true }) })
    case 'new-session-with':
      return p.newSessionWith(command.text)
    case 'show-chat':
      return p.post({ kind: 'show-chat', chatId: command.chatId })
    case 'open-terminal':
      return p.post({ kind: 'open-terminal' })
    case 'open-view':
      return p.post({ kind: 'open-view', value: command.value })
    case 'open-artifact':
      return p.post({ kind: 'open-artifact', id: command.id })
    // The palette's, run by the workspace like the menu's (it lists the page ones with a browser on screen only).
    // Main reads the focused page's selection itself (src/main/index.ts): the command never comes here.
    case 'add-selection-to-chat':
      return
    case 'show-browser':
    case 'new-browser-tab':
    case 'toggle-devtools':
    case 'close-browser-tab':
    case 'cycle-browser-tab':
    case 'focus-address':
    case 'toggle-terminal':
    case 'run':
      return p.post({ kind: 'command', command })
    default:
      // A new command needs its case.
      command satisfies never
  }
}
