import type { AppCommand } from '../../../shared/core/commands'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { WorkspaceTab } from '../../../shared/core/workspace'

/** DataTransfer type of a workspace pill dragged along the session bar to reorder the pills. */
export const WORKSPACE_PILL_DRAG_TYPE = 'application/x-renshi-workspace-pill'

/** A tool of the browser toolbar a shortcut or the palette can start. */
export type BrowserTool = 'comment' | 'screenshot' | 'record'

/** The chat commands the chat pane (SessionView) runs: the menu's, and the palette's on the last answer. */
export const CHAT_COMMANDS = ['new-chat', 'reopen-chat', 'close-chat', 'cycle-chat', 'go-to-turn', 'step-turn', 'copy-last-answer', 'branch-last-answer', 'dictate'] as const satisfies readonly AppCommand['type'][]
export type ChatCommand = Extract<AppCommand, { type: (typeof CHAT_COMMANDS)[number] }>
/** The chat commands the active chat's turn rail runs (SessionView hands them to its `Chat`). */
export type TurnCommand = Extract<AppCommand, { type: 'go-to-turn' | 'step-turn' }>
/** The dictate key on the active chat's message box (SessionView hands it to its `Chat`). */
export type DictateCommand = Extract<AppCommand, { type: 'dictate' }>

/** The menu's commands the workspace runs itself: its tabs, the list layout, the terminal, the browsers. */
export const WORKSPACE_COMMANDS = [
  'show-workspace-tab',
  'toggle-list-layout',
  'toggle-terminal',
  'run',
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
] as const satisfies readonly AppCommand['type'][]
export type WorkspaceCommand = Extract<AppCommand, { type: (typeof WORKSPACE_COMMANDS)[number] }>

export const isChatCommand = (command: { type: string }): command is ChatCommand => (CHAT_COMMANDS as readonly string[]).includes(command.type)
export const isWorkspaceCommand = (command: { type: string }): command is WorkspaceCommand =>
  (WORKSPACE_COMMANDS as readonly string[]).includes(command.type)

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

/** What the workspace is asked to do: by the palette, the line under the message box, the chat pane, or a menu command. */
export type WorkspaceRequest =
  /** A menu command the workspace runs as it always did (`WORKSPACE_COMMANDS`). */
  | { kind: 'command'; command: WorkspaceCommand }
  | { kind: 'show-tab'; tab: WorkspaceTab }
  /** The Terminal, shown with a shell (the palette's Open terminal; ⌘J's command toggles it). */
  | { kind: 'open-terminal' }
  /** An app's view placed in this session, shown (its `DynamicWorkspaceTab.value`; the palette). */
  | { kind: 'open-view'; value: string }
  /** Tree ↔ strip in the list tab on screen (Uploads), else in Artifacts, which it shows. */
  | { kind: 'toggle-list-layout' }
  /** An agent artifact, in Artifacts (the palette, "Edit with the agent"). */
  | { kind: 'open-artifact'; id: string }
  /** A file of the session's folder, in Files: one whose edits could not be saved as it closed, or a server's, from the list of MCP servers. `path`: in that folder, or a folder of it (`folder`), shown in the tree. */
  | { kind: 'open-file'; path: string; line?: number; folder?: boolean }
  /** A chat attachment clicked, or the artifact an agent checks: its tab, with it selected (`revealTarget`). */
  | { kind: 'reveal'; id: string; /** What to open in a folder artifact; '' = the folder itself. */ file?: string }
  /** The Changes tab with the commit message focused (Commit… under the message box). */
  | { kind: 'commit' }
  /** A browser of the session, shown, with a new tab on `url` (a link ⌘-clicked in the thread). */
  | { kind: 'show-browser'; id: BrowserId; url?: string }
  /** Reload the page of the browser on screen (the palette). */
  | { kind: 'reload-browser' }
  /** Comment, Screenshot or Record in the browser on screen, or the one looked at last (their shortcuts, the palette). */
  | { kind: 'browser-tool'; tool: BrowserTool }
  /** Find in page / print, in the browser on screen or the one looked at last (the palette). */
  | { kind: 'find-in-page' }
  | { kind: 'print-page' }
  /** History over the page, or bookmark the page, of the browser on screen or the one looked at last (the palette). */
  | { kind: 'browser-history' }
  | { kind: 'bookmark-page' }
  /** Add the page of the browser on screen as a view of the project (the palette, while it is an identity's web page). */
  | { kind: 'add-site-view' }
  /** A site view of the project (`SiteView.id`): a new browser on it, shown (the palette). */
  | { kind: 'open-site-view'; id: string }
  /** Full screen for the browser on screen, or the one looked at last, shown first (the palette). */
  | { kind: 'browser-full-screen' }

/**
 * What the chat pane is asked to do: text for the active chat's composer (`append`: after what is written there,
 * `before`: before it), another of the session's chats on screen, a chat command (the menu's, the palette's), or the caret
 * at the end of a chat's composer once it is on screen (an app's Attach to chat).
 */
export type ChatPaneRequest =
  | { kind: 'compose'; text: string; append?: true; before?: true }
  | { kind: 'show-chat'; chatId: ChatId }
  | { kind: 'chat'; command: ChatCommand }
  | { kind: 'focus-chat'; chat: ChatId }

/** Something the app asks one session's screen to do (GLOSSARY: Session request), posted on `commands/session-channel`. */
export type SessionRequest = WorkspaceRequest | ChatPaneRequest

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
export const isBrowserRequest = (request: SessionRequest): request is BrowserRequest => (BROWSER_REQUESTS as readonly string[]).includes(request.kind)

const LANGUAGES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  css: 'css',
  html: 'html',
  md: 'markdown',
  py: 'python',
  sql: 'sql',
  sh: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  yaml: 'yaml'
}

/** Highlighter language for a file name ("text" when there is none). */
export function languageFor(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  return LANGUAGES[ext] ?? 'text'
}

export { formatSize } from '../../../features/files/shared'

/** Shows an artifact's file, by its id among the open ones ("<artifact id>/<file>"; no file: one at the top). */
export function artifactFileRequest(id: string): WorkspaceRequest {
  const slash = id.indexOf('/')
  const file = id.slice(slash + 1)
  return { kind: 'reveal', id: id.slice(0, slash), ...(file && { file }) }
}
