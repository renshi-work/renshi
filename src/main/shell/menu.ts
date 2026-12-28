import { Menu, type MenuItemConstructorOptions } from 'electron'
import { CHAT_ARROWS, SHORTCUTS, type Shortcut } from '../../shared/core/shortcuts'
import { isMac } from '../platform'
import type { AppCommand } from '../../shared/core/commands'
import type { ZoomDirection } from '../../features/browsers/shared'
import type { EditorKey } from '../../features/apps/shared'

/** "mod+shift+e" -> "CmdOrCtrl+Shift+E" (also the page's right-click menu's hint, `menuAccelerator`). */
export function accelerator(keys: string): string {
  const map: Record<string, string> = {
    mod: 'CmdOrCtrl',
    ctrl: 'Ctrl',
    shift: 'Shift',
    alt: 'Alt',
    tab: 'Tab',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    pageup: 'PageUp',
    pagedown: 'PageDown'
  }
  return keys
    .split('+')
    .map((k) => map[k] ?? k.toUpperCase())
    .join('+')
}

/**
 * The application menu owns the app's keyboard shortcuts: menu accelerators
 * fire even while the embedded browser view has focus, where the renderer
 * never sees the key events. On Windows and Linux the menu bar is hidden (the
 * window has no title bar, see index.ts) but the menu stays set, so its
 * accelerators keep working; every command in it is also a shortcut or in the
 * command palette.
 */
export function installMenu(
  send: (command: AppCommand) => void,
  zoom: (direction: ZoomDirection) => void,
  history: (action: 'undo' | 'redo') => void,
  options: { feedback: boolean } = { feedback: false }
) {
  const item = (shortcut: Shortcut, label = shortcut.label, itemId?: string): MenuItemConstructorOptions => {
    // A key an app page may claim (`editorKey`) is hideable: hidden, it reaches the page.
    const id = itemId ?? (shortcut.editorKey && editorKeyItem(shortcut.editorKey))
    return {
      id,
    label,
      accelerator: accelerator(shortcut.keys),
      // A hidden item must leave its keys to the page or the focused field (macOS keeps them otherwise).
      ...(id && HIDEABLE_ITEMS.includes(id) ? { acceleratorWorksWhenHidden: false } : {}),
      click: () => send(shortcut.command)
    }
  }

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            role: 'appMenu' as const,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              item(SHORTCUTS.settings, 'Settings…'),
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        item(SHORTCUTS.newSession, 'New Session'),
        { type: 'separator' },
        item(SHORTCUTS.addProject, 'Open Project…'),
        item(SHORTCUTS.cloneRepo, 'Clone Repository…'),
        { type: 'separator' },
        { ...item(SHORTCUTS.saveFile, 'Save', SAVE_ITEM), enabled: false },
        { type: 'separator' },
        item(SHORTCUTS.exportReport, 'Export Report…', REPORT_ITEM),
        ...(isMac ? [] : [{ type: 'separator' as const }, item(SHORTCUTS.settings, 'Settings…')]),
        { type: 'separator' },
        // ⌘W closes the browser tab, as in a browser; the window moves to ⇧⌘W. Elsewhere the
        // one window's close button quits, so the menu offers Exit (Quit on Linux) instead.
        isMac ? { role: 'close', accelerator: 'Shift+CmdOrCtrl+W' } : { role: 'quit' }
      ]
    },
    {
      // The editMenu role's items, except Undo / Redo: ours, so that right after a replacement they reach the find
      // row's document from its fields (features/find); everywhere else they do what the roles do (index.ts).
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => history('undo') },
        { label: 'Redo', accelerator: isMac ? 'Shift+CmdOrCtrl+Z' : 'Ctrl+Y', click: () => history('redo') },
        ...(isMac ? [] : [{ label: 'Redo', accelerator: 'Ctrl+Shift+Z', visible: false, acceleratorWorksWhenHidden: true, click: () => history('redo') }]),
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac
          ? [{ role: 'pasteAndMatchStyle' as const }, { role: 'delete' as const }, { role: 'selectAll' as const }]
          : [{ role: 'delete' as const }, { type: 'separator' as const }, { role: 'selectAll' as const }]),
        { type: 'separator' },
        item(SHORTCUTS.find, 'Find…', FIND_ITEM.find),
        item(SHORTCUTS.findReplace, 'Find and Replace…', FIND_ITEM.replace),
        item(SHORTCUTS.findNext, 'Find Next', FIND_ITEM.next),
        item(SHORTCUTS.findPrevious, 'Find Previous', FIND_ITEM.previous),
        // F3 / ⇧F3 as well, as in VS Code (fn+F3 on most Mac keyboards); one key per item, so hidden twins.
        ...(isMac
          ? [
              { ...item({ ...SHORTCUTS.findNext, keys: 'f3' }, 'Find Next', FIND_ITEM.nextF3), visible: false, acceleratorWorksWhenHidden: true },
              { ...item({ ...SHORTCUTS.findPrevious, keys: 'shift+f3' }, 'Find Previous', FIND_ITEM.previousF3), visible: false, acceleratorWorksWhenHidden: true },
              item(SHORTCUTS.findUseSelection, 'Use Selection for Find', FIND_ITEM.useSelection)
            ]
          : []),
        ...(isMac
          ? [
              { type: 'separator' as const },
              { label: 'Speech', submenu: [{ role: 'startSpeaking' as const }, { role: 'stopSpeaking' as const }] }
            ]
          : [])
      ]
    },
    {
      label: 'View',
      submenu: [
        item(SHORTCUTS.palette, 'Command Palette…'),
        item(SHORTCUTS.toggleSidebar, 'Toggle Sidebar'),
        { type: 'separator' },
        item(SHORTCUTS.showChanges, 'Changes'),
        item(SHORTCUTS.showFiles, 'Files'),
        item(SHORTCUTS.showArtifacts, 'Artifacts'),
        item(SHORTCUTS.toggleListLayout, 'Hide the List / Show the List'),
        item(SHORTCUTS.showCaptures, 'Captures'),
        item(SHORTCUTS.showDownloads, 'Downloads'),
        item(SHORTCUTS.showUploads, 'Uploads'),
        item(SHORTCUTS.showNotes, 'Notes'),
        item(SHORTCUTS.showContext, 'Context'),
        item(SHORTCUTS.toggleTerminal, 'Toggle Terminal'),
        item(SHORTCUTS.toggleBookmarksBar, 'Show / Hide Bookmarks Bar'),
        { type: 'separator' },
        { role: 'reload' },
        // ⌥⌘I (Ctrl+Shift+I elsewhere) belongs to the browser's DevTools; the app's own move one key over.
        { role: 'toggleDevTools', label: 'Toggle App Developer Tools', accelerator: 'Alt+Shift+CmdOrCtrl+I' },
        { type: 'separator' },
        // Not the zoom roles: the keys zoom the page while focus is in a browser, the app elsewhere (WindowBrowsers.zoomFocused).
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => zoom('reset') },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => zoom('in') },
        // ⌘= is the key most people press for ⌘+; macOS only matches a menu's own key.
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => zoom('in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoom('out') },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      // The browser shown in the workspace; hidden while it is not on screen (updateMenu).
      id: BROWSER_MENU,
      label: 'Browser',
      submenu: [
        item(SHORTCUTS.newBrowserTab, 'New Tab', BROWSER_ITEM.newTab),
        item(SHORTCUTS.closeBrowserTab, 'Close Tab', BROWSER_ITEM.closeTab),
        item(SHORTCUTS.nextBrowserTab, 'Next Tab', BROWSER_ITEM.nextTab),
        item(SHORTCUTS.previousBrowserTab, 'Previous Tab', BROWSER_ITEM.previousTab),
        { type: 'separator' },
        item(SHORTCUTS.focusAddress, 'Open Location', PAGE_ITEM.location),
        item(SHORTCUTS.browserHistory, 'History', PAGE_ITEM.history),
        item(SHORTCUTS.bookmarkPage, 'Bookmark This Page…', PAGE_ITEM.bookmark),
        { type: 'separator' },
        item(SHORTCUTS.printPage, 'Print…', PAGE_ITEM.print),
        { type: 'separator' },
        item(SHORTCUTS.commentElement, 'Comment on an Element', BROWSER_ITEM.comment),
        item(SHORTCUTS.takeScreenshot, 'Take Screenshot', BROWSER_ITEM.screenshot),
        item(SHORTCUTS.toggleRecording, 'Start or Stop Recording', BROWSER_ITEM.record),
        item(SHORTCUTS.addSelectionToChat, 'Add Selection to Chat', PAGE_ITEM.addSelection),
        item(SHORTCUTS.toggleDevtools, 'Toggle DevTools', BROWSER_ITEM.devtools),
        { ...item(SHORTCUTS.browserFullScreen, 'Full Screen', PAGE_ITEM.fullScreen), type: 'checkbox', checked: false },
        item(SHORTCUTS.showBrowser, 'Open Browser', BROWSER_ITEM.show)
      ]
    },
    {
      label: 'Session',
      submenu: [
        item(SHORTCUTS.searchSessions, 'Search Sessions'),
        item(SHORTCUTS.previousSession, 'Previous Session'),
        item(SHORTCUTS.nextSession, 'Next Session'),
        { type: 'separator' },
        item(SHORTCUTS.run, 'Run'),
        item(SHORTCUTS.openIn, 'Open in Preferred App'),
        // ⌘1…⌘9 jump to the Nth session in the sidebar; hidden to keep the menu short.
        ...Array.from({ length: 9 }, (_, i) => ({
          ...item({ label: `Session ${i + 1}`, keys: `mod+${i + 1}`, command: { type: 'go-to-session', index: i } }),
          visible: false,
          acceleratorWorksWhenHidden: true
        }))
      ]
    },
    {
      // The chats of the active session: each has its own agent.
      label: 'Chat',
      submenu: [
        item(SHORTCUTS.newChat, 'New Chat'),
        item(SHORTCUTS.closeChat, 'Close Chat'),
        { id: REOPEN_ITEM, label: 'Reopen Closed Chat', enabled: false, click: () => send({ type: 'reopen-chat' }) },
        { type: 'separator' },
        item(SHORTCUTS.nextChat, 'Next Chat'),
        item(SHORTCUTS.previousChat, 'Previous Chat'),
        // ⌘→ / ⌘← as well on macOS; one key per item, so hidden twins.
        ...(isMac
          ? [CHAT_ARROWS.next, CHAT_ARROWS.previous].map((arrow) => ({ ...item(arrow), visible: false, acceleratorWorksWhenHidden: true }))
          : []),
        { type: 'separator' },
        item(SHORTCUTS.goToTurn, 'Go to Turn…'),
        item(SHORTCUTS.previousTurn, 'Previous Turn'),
        item(SHORTCUTS.nextTurn, 'Next Turn'),
        { type: 'separator' },
        item(SHORTCUTS.stopAgent, 'Stop Agent'),
        // Its key is main's key watch (features/dictation/main/keys.ts): the item only shows it (macOS still fires it,
        // and index.ts drops that one), a click toggles.
        { ...item(SHORTCUTS.dictate, 'Dictate'), registerAccelerator: false }
      ]
    },
    // Elsewhere the window menu is Minimize and Close, and its Close would take Ctrl+W from
    // the browser tab; the title bar's own buttons do both.
    ...(isMac ? [{ role: 'windowMenu' as const }] : []),
    // Send feedback (features/feedback). The bar is hidden off macOS: the sidebar's Feedback button and the palette
    // reach the same dialog there.
    ...(options.feedback
      ? [
          {
            label: 'Help',
            role: 'help' as const,
            submenu: [
              item(SHORTCUTS.reportBug, 'Report a Bug…'),
              { label: 'Send Feedback…', click: () => send({ type: 'send-feedback', entry: 'menu-feedback' }) }
            ]
          }
        ]
      : [])
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Menu items that only make sense in a session with a browser. */
const BROWSER_ITEM = {
  newTab: 'new-browser-tab',
  closeTab: 'close-browser-tab',
  nextTab: 'next-browser-tab',
  previousTab: 'previous-browser-tab',
  devtools: 'toggle-devtools',
  comment: 'comment-element',
  screenshot: 'take-screenshot',
  record: 'toggle-recording',
  show: 'show-browser'
} as const
const BROWSER_ITEMS: string[] = Object.values(BROWSER_ITEM)
/** Items for the page on screen: elsewhere their keys are the focused field's (⌘P is free). */
const PAGE_ITEM = {
  print: 'print-page',
  location: 'focus-address',
  history: 'browser-history',
  bookmark: 'bookmark-page',
  fullScreen: 'browser-full-screen',
  addSelection: 'add-selection-to-chat'
} as const
const PAGE_ITEMS: string[] = Object.values(PAGE_ITEM)
/** Find: enabled while a browser, a document or Settings is on screen; elsewhere ⌘F, ⌘G… are the focused field's. */
const FIND_ITEM = {
  find: 'find',
  replace: 'find-replace',
  next: 'find-next',
  previous: 'find-previous',
  nextF3: 'find-next-f3',
  previousF3: 'find-previous-f3',
  useSelection: 'find-use-selection'
} as const
const FIND_ITEMS: string[] = Object.values(FIND_ITEM)
const BROWSER_MENU = 'browser-menu'
const REPORT_ITEM = 'export-report'
/** Enabled while a file saved by hand is on screen; elsewhere ⌘S is the page's. */
const SAVE_ITEM = 'save-file'
/** Off unless the session on screen has a closed chat. */
const REOPEN_ITEM = 'reopen-chat'
/** The item of the shortcut whose keys an app page claims as `key` (shortcuts.ts `editorKey`): Toggle Sidebar, Toggle Terminal. */
const editorKeyItem = (key: EditorKey) => `editor-key-${key}`
const EDITOR_KEY_ITEMS = Object.values(SHORTCUTS as Record<string, Shortcut>).flatMap((s) => (s.editorKey ? [editorKeyItem(s.editorKey)] : []))
/** Items updateMenu hides: their shortcuts must not fire while hidden. */
const HIDEABLE_ITEMS = [...BROWSER_ITEMS, ...PAGE_ITEMS, REPORT_ITEM, ...EDITOR_KEY_ITEMS]

type MenuState = {
  browser: boolean
  page: boolean
  find: boolean
  save: boolean
  report: boolean
  reopen: boolean
  fullScreen: boolean
  /** The keys the focused app page claims (`system.setEditorKeys`): their items hide, so the keys reach the page. */
  editorKeys: readonly EditorKey[]
}
let shown: ({ menu: Menu } & MenuState) | null = null

/**
 * Shows the browser items only while the session on screen has a browser, Print only while a browser is on screen,
 * and Export Report only while the session on screen has findings or a chat that records them; Reopen Closed Chat is
 * enabled only while the session on screen has a closed chat. Hidden items are
 * disabled too, so their shortcuts reach the page or the focused field. The find items stay in the Edit menu, enabled
 * only while something can be searched (a browser or a document on screen, Settings); Save is enabled only while a file
 * saved by hand is on screen. Toggle Sidebar (⌘B) and Toggle Terminal (⌘J) hide while an app page with the focus claims
 * their keys (a mail editor's bold, Ask agent).
 */
export function updateMenu(state: MenuState) {
  const menu = Menu.getApplicationMenu()
  if (!menu) return
  if (
    shown &&
    shown.menu === menu &&
    shown.browser === state.browser &&
    shown.page === state.page &&
    shown.find === state.find &&
    shown.save === state.save &&
    shown.report === state.report &&
    shown.reopen === state.reopen &&
    shown.fullScreen === state.fullScreen &&
    shown.editorKeys.join() === state.editorKeys.join()
  )
    return
  shown = { menu, ...state }
  const show = (ids: string[], on: boolean) => {
    for (const id of ids) {
      const entry = menu.getMenuItemById(id)
      if (!entry) continue
      entry.visible = on
      entry.enabled = on
    }
  }
  show(BROWSER_ITEMS, state.browser)
  show(PAGE_ITEMS, state.page)
  for (const id of FIND_ITEMS) {
    const entry = menu.getMenuItemById(id)
    if (entry) entry.enabled = state.find
  }
  const save = menu.getMenuItemById(SAVE_ITEM)
  if (save) save.enabled = state.save
  const browserMenu = menu.getMenuItemById(BROWSER_MENU)
  if (browserMenu) browserMenu.visible = state.browser
  const report = menu.getMenuItemById(REPORT_ITEM)
  if (report) {
    report.visible = state.report
    report.enabled = state.report
  }
  const reopen = menu.getMenuItemById(REOPEN_ITEM)
  if (reopen) reopen.enabled = state.reopen
  const fullScreen = menu.getMenuItemById(PAGE_ITEM.fullScreen)
  if (fullScreen) fullScreen.checked = state.fullScreen
  for (const shortcut of Object.values(SHORTCUTS as Record<string, Shortcut>)) {
    if (shortcut.editorKey) show([editorKeyItem(shortcut.editorKey)], !state.editorKeys.includes(shortcut.editorKey))
  }
}
