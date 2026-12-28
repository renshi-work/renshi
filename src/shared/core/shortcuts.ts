import { IS_MAC } from './platform'
import type { AppCommand } from './commands'
import type { EditorKey } from './editor-keys'

/**
 * macOS keys, then the Windows/Linux ones where ⌘⌥ does not translate: Ctrl+Alt+letter is
 * AltGr on many keyboard layouts (it types ę, ó, €…), and Ctrl+Alt+arrows switch workspaces
 * (Linux) or rotate the screen (some Windows drivers).
 */
const keys = (mac: string, other: string) => (IS_MAC ? mac : other)

/**
 * App-wide shortcuts. The main process turns these into menu accelerators
 * (src/main/shell/menu.ts); the renderer shows them (Kbd hints, Settings → Keyboard
 * shortcuts). Keys use "mod" for ⌘ on macOS and Ctrl elsewhere, so "mod+…" and
 * "ctrl+…" must never share the rest of a combination on the same platform (showChanges is
 * ctrl+shift+g on macOS only, where findPrevious's mod+shift+g is another key).
 *
 * Not listed here (a native paste variant, not a command): mod+shift+V in a message field pastes
 * the clipboard as plain text, never as a file or "Pasted text" chip (chat/composer/use-file-attach).
 */
export const SHORTCUTS = {
  newSession: { label: 'New session', keys: 'mod+n', command: { type: 'new-session' } },
  addProject: { label: 'Add project folder', keys: 'mod+o', command: { type: 'add-project' } },
  cloneRepo: { label: 'Clone GitHub repository', keys: 'mod+shift+o', command: { type: 'clone-repo' } },
  palette: { label: 'Command palette', keys: 'mod+k', command: { type: 'palette' } },
  settings: { label: 'Settings', keys: 'mod+,', command: { type: 'settings' } },
  exportReport: { label: 'Export report', keys: keys('mod+alt+e', 'mod+shift+x'), command: { type: 'export-report' } },
  openIn: { label: 'Open in preferred app', keys: keys('mod+alt+o', 'mod+shift+f'), command: { type: 'open-in' } },
  showBrowser: { label: 'Open browser', keys: 'mod+shift+b', command: { type: 'show-browser' } },
  newChat: { label: 'New chat', keys: 'mod+shift+t', command: { type: 'new-chat' } },
  closeChat: { label: 'Close chat', keys: keys('mod+alt+w', 'mod+shift+w'), command: { type: 'close-chat' } },
  nextChat: { label: 'Next chat', keys: 'ctrl+tab', command: { type: 'cycle-chat', offset: 1 } },
  previousChat: { label: 'Previous chat', keys: 'ctrl+shift+tab', command: { type: 'cycle-chat', offset: -1 } },
  // The active chat's turn rail: its list of turns, and a step to the previous / next message the user sent.
  goToTurn: { label: 'Go to turn', keys: 'mod+shift+p', command: { type: 'go-to-turn' } },
  previousTurn: { label: 'Previous turn', keys: 'mod+shift+up', command: { type: 'step-turn', offset: -1 } },
  nextTurn: { label: 'Next turn', keys: 'mod+shift+down', command: { type: 'step-turn', offset: 1 } },
  // ⇧⌘G is Find previous on macOS (as in VS Code, whose Source Control key ⌃⇧G this takes).
  showChanges: { label: 'Open changes', keys: keys('ctrl+shift+g', 'mod+shift+g'), command: { type: 'show-workspace-tab', tab: 'changes' } },
  showFiles: { label: 'Open files', keys: 'mod+shift+e', command: { type: 'show-workspace-tab', tab: 'files' } },
  showArtifacts: { label: 'Open artifacts', keys: 'mod+shift+a', command: { type: 'show-workspace-tab', tab: 'artifacts' } },
  toggleListLayout: {
    label: 'Hide the list / Show the list',
    keys: keys('mod+alt+l', 'mod+shift+l'),
    command: { type: 'toggle-list-layout' }
  },
  showCaptures: { label: 'Open captures', keys: 'mod+shift+m', command: { type: 'show-workspace-tab', tab: 'captures' } },
  // ⌘⇧D is Dictate: Chrome's ⌘⇧J on macOS; off macOS Ctrl+Shift+J is Search sessions.
  showDownloads: { label: 'Open downloads', keys: keys('mod+shift+j', 'alt+shift+d'), command: { type: 'show-workspace-tab', tab: 'downloads' } },
  showUploads: { label: 'Open uploads', keys: 'mod+shift+u', command: { type: 'show-workspace-tab', tab: 'uploads' } },
  showNotes: { label: 'Open notes', keys: 'mod+shift+n', command: { type: 'show-workspace-tab', tab: 'notes' } },
  showContext: { label: 'Open context', keys: 'mod+shift+c', command: { type: 'show-workspace-tab', tab: 'context' } },
  // An app page's editor or screen claims ⌘J while focused (`editorKey`): Ask agent there.
  toggleTerminal: { label: 'Toggle terminal', keys: 'mod+j', command: { type: 'toggle-terminal' }, editorKey: 'ask' },
  // ⌃⌘F / F11 stay the window's own full screen (the View menu); ⌃⇧F is another key than searchSessions' ⌘⇧F.
  browserFullScreen: { label: 'Browser full screen', keys: keys('ctrl+shift+f', 'shift+f11'), command: { type: 'browser-full-screen' } },
  toggleDevtools: { label: 'Toggle browser DevTools', keys: keys('mod+alt+i', 'mod+shift+i'), command: { type: 'toggle-devtools' } },
  takeScreenshot: { label: 'Take screenshot', keys: 'mod+shift+s', command: { type: 'take-screenshot' } },
  commentElement: { label: 'Comment on an element', keys: 'mod+shift+k', command: { type: 'comment-element' } },
  toggleRecording: { label: 'Start or stop recording', keys: 'mod+shift+y', command: { type: 'toggle-recording' } },
  // ⌘⇧Q is macOS's Log Out, so ⌃⇧Q there.
  addSelectionToChat: { label: 'Add selection to chat', keys: keys('ctrl+shift+q', 'mod+shift+q'), command: { type: 'add-selection-to-chat' } },
  newBrowserTab: { label: 'New browser tab', keys: 'mod+t', command: { type: 'new-browser-tab' } },
  closeBrowserTab: { label: 'Close browser tab', keys: 'mod+w', command: { type: 'close-browser-tab' } },
  // The file on screen that saves by hand (the Files tab).
  saveFile: { label: 'Save file', keys: 'mod+s', command: { type: 'save-file' } },
  // Find: the browser on screen, else the document on screen (an artifact, Notes), else Settings' search.
  find: { label: 'Find', keys: 'mod+f', command: { type: 'find' } },
  findReplace: { label: 'Find and replace', keys: keys('mod+alt+f', 'mod+h'), command: { type: 'find', replace: true } },
  findNext: { label: 'Find next', keys: keys('mod+g', 'f3'), command: { type: 'find-step', offset: 1 } },
  findPrevious: { label: 'Find previous', keys: keys('mod+shift+g', 'shift+f3'), command: { type: 'find-step', offset: -1 } },
  /** macOS only (the menu has no such item elsewhere). */
  findUseSelection: { label: 'Use selection for find', keys: 'mod+e', command: { type: 'find-use-selection' } },
  printPage: { label: 'Print page', keys: 'mod+p', command: { type: 'print-page' } },
  // Off macOS Ctrl+H is Find and replace and Ctrl+Y is Redo.
  browserHistory: { label: 'Browser history', keys: keys('mod+y', 'mod+shift+h'), command: { type: 'browser-history' } },
  bookmarkPage: { label: 'Bookmark this page', keys: 'mod+d', command: { type: 'bookmark-page' } },
  // ⌘⇧B is Open browser and ⌘B the sidebar; Ctrl+Shift+B is taken off macOS and Ctrl+Alt+letter is AltGr.
  toggleBookmarksBar: { label: 'Show or hide the bookmarks bar', keys: keys('mod+alt+b', 'mod+shift+k'), command: { type: 'toggle-bookmarks-bar' } },
  focusAddress: { label: 'Open location', keys: 'mod+l', command: { type: 'focus-address' } },
  nextBrowserTab: { label: 'Next browser tab', keys: keys('mod+alt+right', 'mod+pagedown'), command: { type: 'cycle-browser-tab', offset: 1 } },
  previousBrowserTab: { label: 'Previous browser tab', keys: keys('mod+alt+left', 'mod+pageup'), command: { type: 'cycle-browser-tab', offset: -1 } },
  run: { label: 'Run', keys: 'mod+shift+r', command: { type: 'run' } },
  // A mail editor in an app page claims ⌘B while focused (`editorKey`): bold there.
  toggleSidebar: { label: 'Toggle sidebar', keys: 'mod+b', command: { type: 'toggle-sidebar' }, editorKey: 'bold' },
  // Ctrl+Shift+F is Open in preferred app off macOS; J for jump.
  searchSessions: { label: 'Search sessions', keys: keys('mod+shift+f', 'mod+shift+j'), command: { type: 'search-sessions' } },
  previousSession: { label: 'Previous session', keys: keys('mod+alt+up', 'alt+up'), command: { type: 'previous-session' } },
  nextSession: { label: 'Next session', keys: keys('mod+alt+down', 'alt+down'), command: { type: 'next-session' } },
  stopAgent: { label: 'Stop agent', keys: 'mod+.', command: { type: 'stop-agent' } },
  // The active chat's message box (features/dictation). Its key down and up come from main's `before-input-event`
  // (features/dictation/main/keys.ts: hold-to-talk needs the release); the menu item's click toggles.
  dictate: { label: 'Dictate', keys: 'mod+shift+d', command: { type: 'dictate', press: 'toggle' } },
  // Send feedback (features/feedback), only in a build with Sentry (the Help menu holds it). F1 is Help off macOS.
  reportBug: { label: 'Report a bug', keys: keys('mod+alt+r', 'f1'), command: { type: 'send-feedback', entry: 'menu-bug' } }
} satisfies Record<string, Shortcut>

/**
 * A shortcut. `editorKey`: a page in an app's frame may claim its keys while it has the focus (`system.setEditorKeys`):
 * the menu item hides (menu.ts) and the key goes to the page.
 */
export interface Shortcut {
  label: string
  keys: string
  command: AppCommand
  editorKey?: EditorKey
}

/**
 * macOS: a second pair of keys for the previous / next chat (Settings lists it beside the first). In a text field that
 * holds text they keep moving the caret (`caretField`). None elsewhere: there Ctrl+←/→ move by a word and Alt+←/→ are
 * the browser's Back and Forward.
 */
export const CHAT_ARROWS = {
  next: { label: 'Next chat', keys: 'mod+right', command: { type: 'cycle-chat', offset: 1, arrow: true } },
  previous: { label: 'Previous chat', keys: 'mod+left', command: { type: 'cycle-chat', offset: -1, arrow: true } }
} satisfies Record<string, { label: string; keys: string; command: AppCommand }>

/**
 * Comment on the selected text: in an artifact or a note (its bubble menu, TipTap's Mod-Alt-c in NoteEditor) and in
 * the chat's transcript (Reply). Not a menu accelerator, which would take it from whichever of them lacks the focus.
 */
export const COMMENT_SELECTION_KEYS = 'mod+alt+c'
