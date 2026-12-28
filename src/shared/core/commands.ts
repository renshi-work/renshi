/**
 * The commands main forwards to the renderer: menu accelerators and notification clicks (`AppCommand`, carried by the
 * `command` event of the `system` contract). Core, below the composition files, so shared/core/shortcuts.ts and features can
 * name them without reaching every feature.
 */
import type { ZoomDirection } from '../../features/browsers/shared'
import type { FindCommand } from '../../features/find/shared'
import type { FeedbackEntry } from './feedback'
import type { ChatId } from './ids'
import type { WorkspaceTab } from './workspace'

/**
 * Menu accelerators and notification clicks, forwarded from the main process. The command palette sends them too
 * (renderer/src/commands/dispatch.ts), with the optional fields only it fills.
 */
export type AppCommand =
  /** ⌘N: the new session page of `project` (the palette's "New session in ‹project›"), else of the one asked for. */
  | { type: 'new-session'; project?: string }
  /** `page`: the keyboard was in a browser's page (main says it: the renderer cannot see a page's focus). */
  | { type: 'palette'; page?: true }
  | { type: 'toggle-sidebar' }
  /** Shows the sidebar and puts the cursor in its search field. */
  | { type: 'search-sessions' }
  /** Settings on `page` (a Settings page id, renderer/src/settings/page-ids.ts) and its row `target` (the palette's), else General. */
  | { type: 'settings'; page?: string; target?: string }
  | { type: 'export-report' }
  /** The session's folder in `appId` (the palette's "Open in …"), else in the preferred app. */
  | { type: 'open-in'; appId?: string }
  | { type: 'stop-agent' }
  /**
   * The dictate key (⌘⇧D) on the active chat's message box: `down` / `up` as pressed (main's key watch, with how long it
   * was held), `toggle` from the menu's item or the palette. Settings → Voice's shortcut mode reads them (features/dictation).
   */
  | { type: 'dictate'; press: 'down' | 'up' | 'toggle'; heldMs?: number }
  | { type: 'previous-session' }
  | { type: 'next-session' }
  | { type: 'go-to-session'; index: number }
  | { type: 'open-session'; sessionId: string; chatId?: ChatId }
  /** A notification's banner was clicked. */
  | { type: 'open-notification'; id: string }
  /** A new chat tab in the active session (its empty one if it has one). */
  | { type: 'new-chat' }
  /** Opens a closed chat of the active session again: `chatId`, else the one closed last. */
  | { type: 'reopen-chat'; chatId?: ChatId }
  /** Closes the active chat at once (it comes back from Closed chats). */
  | { type: 'close-chat' }
  /** Activates the next / previous open chat of the active session, by slot. `arrow`: pressed as ⌘→ / ⌘← (`CHAT_ARROWS`), the caret's in a field with text. */
  | { type: 'cycle-chat'; offset: 1 | -1; arrow?: true }
  /** Opens the active chat's list of turns (the turn rail's), the caret in its search. */
  | { type: 'go-to-turn' }
  /** Scrolls the active chat's thread to the previous / next message the user sent. */
  | { type: 'step-turn'; offset: 1 | -1 }
  /** The palette's: the active chat's last finished answer on the clipboard, or in a new chat from there. */
  | { type: 'copy-last-answer' }
  | { type: 'branch-last-answer' }
  | { type: 'add-project' }
  | { type: 'clone-repo' }
  | { type: 'show-workspace-tab'; tab: WorkspaceTab }
  /** The Artifacts tab's list: a tree on the side ↔ a strip on top. */
  | { type: 'toggle-list-layout' }
  /** Shows the browser looked at last in the workspace (opens one when there is none). */
  | { type: 'show-browser' }
  | { type: 'toggle-terminal' }
  | { type: 'toggle-devtools' }
  /** Starts a screenshot of the browser looked at last (showing it). */
  | { type: 'take-screenshot' }
  /** Starts picking an element to comment on in the browser looked at last (showing it), or stops picking. */
  | { type: 'comment-element' }
  /** Starts recording in the browser looked at last (showing it), or stops the recording (to the chat it started for). */
  | { type: 'toggle-recording' }
  /**
   * The menu's "Add Selection to Chat" (⌃⇧Q): the focused page's selection, with its pictures, as a clip in the message box
   * of the chat on screen. Main reads it (the page has the keyboard), so it never reaches the renderer.
   */
  | { type: 'add-selection-to-chat' }
  | { type: 'new-browser-tab' }
  /** File › Save: the open file on screen, where files are saved by hand (features/files `saveOpenFile`). */
  | { type: 'save-file' }
  /**
   * Find, Find and Replace, Find Next / Previous, Use Selection for Find: the browser on screen's find, else the
   * document on screen's (an artifact's page or file, Notes; features/find), else the Settings search.
   */
  | FindCommand
  /**
   * Edit › Undo / Redo with the app window focused: the renderer gives it to the find row right after a
   * replacement, to the focused editor, or back to main for the focused field (`editHistory`).
   */
  | { type: 'edit-history'; action: 'undo' | 'redo' }
  /** The system print dialog for the browser on screen's page. */
  | { type: 'print-page' }
  /** Opens or closes History over the page of the browser on screen. */
  | { type: 'browser-history' }
  /** Puts the caret in the address field of the browser on screen. */
  | { type: 'focus-address' }
  /** Bookmarks the page of the browser on screen (or edits its bookmark). */
  | { type: 'bookmark-page' }
  /** The browser on screen fills the window, or leaves it (the palette's: the browser looked at last, shown first). */
  | { type: 'browser-full-screen' }
  /** Shows or hides the bookmarks bar (Settings.bookmarksBar). */
  | { type: 'toggle-bookmarks-bar' }
  /** The zoom keys with focus outside a page: the browser on screen when focus is in its panel, else the app. */
  | { type: 'zoom'; direction: ZoomDirection }
  | { type: 'close-browser-tab' }
  | { type: 'cycle-browser-tab'; offset: 1 | -1 }
  | { type: 'run' }
  /** Send feedback (features/feedback): the Help menu's two items, the palette, the sidebar; `error` = the error it is about. */
  | { type: 'send-feedback'; entry: FeedbackEntry; error?: string }
