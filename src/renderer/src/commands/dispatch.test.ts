import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { isChatCommand } from '@/lib/workspace'
import { dispatch, type CommandOrigin, type CommandPorts, type PaletteCommand } from './dispatch'

// The origin table: what each command does from the menu (its shortcut, a menu item, a notification's click) and from
// the palette, written from App's two switches before they became one (runAppCommand, runPaletteCommand). A row with
// no `palette` is a command the palette never sends; one with no `menu`, a command only the palette has.
// `[]` = dispatch does nothing. The menu's session commands are posted as they are (`{ kind: 'chat' | 'command' }`):
// the session's screen runs them itself (SessionView, WorkspacePanel), so they are theirs and not gated.

type Call = [string, ...unknown[]]

interface State {
  activeId?: string | null
  onSessionScreen?: boolean
  composerOnScreen?: boolean
  chat?: { id: ChatId; status: 'idle' | 'running' | 'error' } | null
  gated?: boolean
  sidebarOpen?: boolean
  dark?: boolean
  bookmarksBar?: boolean
  focusedBrowser?: BrowserId
  editor?: { isDestroyed: boolean; isEditable: boolean }
  /** The focused field holds text (⌘← / ⌘→ move its caret). */
  fieldWithText?: boolean
  /** What the find row answers to Undo / Redo (forwardToFind). */
  findTakes?: boolean
  /** The focus is in an app's page: Undo / Redo go there. */
  appTakes?: boolean
  /** An app page claims ⌘B / ⌘J (`appEditorKey`). */
  appKeys?: boolean
}

const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId
const B1 = 'b1' as BrowserId
const SESSION = { id: 's1' } as SessionMeta

/** Fake ports that record each call; trailing undefined arguments are dropped so `f(x)` and `f(x, undefined)` read alike. */
function ports(state: State = {}): { ports: CommandPorts; calls: Call[] } {
  const calls: Call[] = []
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      while (args.length && args[args.length - 1] === undefined) args.pop()
      calls.push([name, ...args])
    }
  const client =
    (name: string) =>
    async (...args: unknown[]) =>
      record(name)(...args)
  const built: CommandPorts = {
    activeId: state.activeId === undefined ? 's1' : state.activeId,
    onSessionScreen: state.onSessionScreen ?? true,
    composerOnScreen: state.composerOnScreen ?? true,
    chat: state.chat === undefined ? { id: C1, status: 'idle' } : state.chat,
    gated: state.gated ?? false,
    sidebarOpen: state.sidebarOpen ?? true,
    dark: state.dark ?? true,
    bookmarksBar: state.bookmarksBar ?? true,
    newSession: record('newSession'),
    newSessionWith: record('newSessionWith'),
    open: record('open'),
    step: record('step'),
    goToSession: record('goToSession'),
    showSettings: record('showSettings'),
    showNotifications: record('showNotifications'),
    showRoutines: record('showRoutines'),
    newRoutine: record('newRoutine'),
    showApp: record('showApp'),
    runAppCommand: record('runAppCommand'),
    showAppShortcuts: record('showAppShortcuts'),
    togglePalette: record('togglePalette'),
    setSidebar: record('setSidebar'),
    searchSessions: record('searchSessions'),
    addProject: record('addProject'),
    cloneRepo: record('cloneRepo'),
    sessionAction: record('sessionAction'),
    exportReport: record('exportReport'),
    openFeedback: record('openFeedback'),
    setTheme: record('setTheme'),
    refreshAgents: record('refreshAgents'),
    focusedBrowser: () => state.focusedBrowser,
    appHistory: (action) => {
      record('appHistory')(action)
      return state.appTakes ?? false
    },
    appEditorKey: (command) => {
      if (!state.appKeys) return false
      record('appEditorKey')(command.type)
      return true
    },
    keepsArrow: () => state.fieldWithText ?? false,
    focusedEditor: () =>
      state.editor && {
        ...state.editor,
        undo: record('editor.undo'),
        redo: record('editor.redo')
      },
    saveFile: record('saveFile'),
    find: {
      command: record('find.command'),
      forward: (action) => {
        record('find.forward')(action)
        return state.findTakes ?? false
      }
    },
    post: record('post'),
    clients: {
      chats: { interrupt: client('chats.interrupt') },
      openIn: { open: client('openIn.open') },
      browsers: { zoom: client('browsers.zoom') },
      system: { zoomApp: client('system.zoomApp'), editHistory: client('system.editHistory') },
      settings: { apply: client('settings.apply') }
    } as unknown as CommandPorts['clients']
  }
  return { ports: built, calls }
}

function run(command: PaletteCommand, origin: CommandOrigin, state?: State): Call[] {
  const { ports: p, calls } = ports(state)
  dispatch(command, origin, p)
  return calls
}

interface Row {
  name: string
  command: PaletteCommand
  state?: State
  menu?: Call[]
  palette?: Call[]
}

const TAB: WorkspaceTab = 'artifacts'

/** A menu command the session's screen runs itself, as dispatch posts it: the chat pane's, else the workspace's. */
function own(command: PaletteCommand): Call {
  return ['post', isChatCommand(command) ? { kind: 'chat', command } : { kind: 'command', command }]
}

const ROWS: Row[] = [
  // Both origins, the same thing.
  { name: 'new-session', command: { type: 'new-session' }, menu: [['newSession']], palette: [['newSession']] },
  { name: 'new-session in a project', command: { type: 'new-session', project: '/p' }, palette: [['newSession', '/p']] },
  { name: 'toggle-sidebar (open)', command: { type: 'toggle-sidebar' }, menu: [['setSidebar', false]], palette: [['setSidebar', false]] },
  {
    name: 'toggle-sidebar (closed)',
    command: { type: 'toggle-sidebar' },
    state: { sidebarOpen: false },
    menu: [['setSidebar', true]],
    palette: [['setSidebar', true]]
  },
  {
    name: 'toggle-sidebar, claimed by an app page',
    command: { type: 'toggle-sidebar' },
    state: { appKeys: true },
    menu: [['appEditorKey', 'toggle-sidebar']],
    palette: [['setSidebar', false]]
  },
  { name: 'search-sessions', command: { type: 'search-sessions' }, menu: [['searchSessions']], palette: [['searchSessions']] },
  { name: 'settings', command: { type: 'settings' }, menu: [['showSettings']], palette: [['showSettings']] },
  { name: 'settings on a page', command: { type: 'settings', page: 'apps' }, palette: [['showSettings', 'apps']] },
  {
    name: 'send feedback',
    command: { type: 'send-feedback', entry: 'menu-bug' },
    menu: [['openFeedback', 'menu-bug']],
    palette: [['openFeedback', 'menu-bug']]
  },
  { name: 'settings on a row', command: { type: 'settings', page: 'git', target: 'branch-prefix' }, palette: [['showSettings', 'git', 'branch-prefix']] },
  { name: 'open-in', command: { type: 'open-in' }, menu: [['openIn.open', 's1']], palette: [['openIn.open', 's1']] },
  { name: 'open-in an app', command: { type: 'open-in', appId: 'zed' }, palette: [['openIn.open', 's1', 'zed']] },
  { name: 'open-in with no session', command: { type: 'open-in' }, state: { activeId: null }, menu: [], palette: [] },
  { name: 'add-project', command: { type: 'add-project' }, menu: [['addProject']], palette: [['addProject']] },
  { name: 'clone-repo', command: { type: 'clone-repo' }, menu: [['cloneRepo']], palette: [['cloneRepo']] },
  {
    name: 'toggle-bookmarks-bar',
    command: { type: 'toggle-bookmarks-bar' },
    menu: [['settings.apply', { type: 'preference', key: 'bookmarksBar', value: false }]],
    palette: [['settings.apply', { type: 'preference', key: 'bookmarksBar', value: false }]]
  },
  { name: 'find', command: { type: 'find' }, menu: [['find.command', { type: 'find' }]], palette: [['find.command', { type: 'find' }]] },
  { name: 'find-step', command: { type: 'find-step', offset: -1 }, menu: [['find.command', { type: 'find-step', offset: -1 }]], palette: [['find.command', { type: 'find-step', offset: -1 }]] },
  { name: 'save-file', command: { type: 'save-file' }, menu: [['saveFile']], palette: [['saveFile']] },
  { name: 'export-report', command: { type: 'export-report' }, menu: [['exportReport', 's1']], palette: [['exportReport', 's1']] },
  { name: 'export-report with no session', command: { type: 'export-report' }, state: { activeId: null }, menu: [], palette: [] },
  { name: 'previous-session', command: { type: 'previous-session' }, menu: [['step', -1]], palette: [['step', -1]] },
  { name: 'next-session', command: { type: 'next-session' }, menu: [['step', 1]], palette: [['step', 1]] },
  { name: 'open-session', command: { type: 'open-session', sessionId: 's2', chatId: C2 }, menu: [['open', 's2', C2]], palette: [['open', 's2', C2]] },

  // Both origins, different things.
  // Stop agent: the menu only stops a running chat; the palette (which lists it while the session runs) asks any.
  { name: 'stop-agent, chat running', command: { type: 'stop-agent' }, state: { chat: { id: C1, status: 'running' } }, menu: [['chats.interrupt', C1]], palette: [['chats.interrupt', C1]] },
  { name: 'stop-agent, chat idle', command: { type: 'stop-agent' }, menu: [], palette: [['chats.interrupt', C1]] },
  { name: 'stop-agent, no chat', command: { type: 'stop-agent' }, state: { chat: null }, menu: [], palette: [] },
  // The browser tools: the menu's only on the session screen; the palette's always (it lists them with a session open).
  ...(
    [
      ['take-screenshot', 'screenshot'],
      ['comment-element', 'comment'],
      ['toggle-recording', 'record']
    ] as const
  ).flatMap(([type, tool]): Row[] => [
    { name: type, command: { type }, menu: [['post', { kind: 'browser-tool', tool }]], palette: [['post', { kind: 'browser-tool', tool }]] },
    { name: `${type} off the session screen`, command: { type }, state: { onSessionScreen: false }, menu: [], palette: [['post', { kind: 'browser-tool', tool }]] }
  ]),
  // Print, History, Bookmark: the menu's are WorkspacePanel's commands (the browser on screen only); the palette's
  // its own requests (the browser on screen, else the one looked at last, shown).
  { name: 'print-page', command: { type: 'print-page' }, menu: [own({ type: 'print-page' })], palette: [['post', { kind: 'print-page' }]] },
  { name: 'browser-history', command: { type: 'browser-history' }, menu: [own({ type: 'browser-history' })], palette: [['post', { kind: 'browser-history' }]] },
  { name: 'bookmark-page', command: { type: 'bookmark-page' }, menu: [own({ type: 'bookmark-page' })], palette: [['post', { kind: 'bookmark-page' }]] },
  { name: 'browser-full-screen', command: { type: 'browser-full-screen' }, menu: [own({ type: 'browser-full-screen' })], palette: [['post', { kind: 'browser-full-screen' }]] },
  // A workspace tab and the list layout: the menu's are WorkspacePanel's commands (the layout one checks forwardToFind
  // first); the palette's are its own requests (no find check).
  {
    name: 'show-workspace-tab',
    command: { type: 'show-workspace-tab', tab: TAB },
    menu: [own({ type: 'show-workspace-tab', tab: TAB })],
    palette: [['post', { kind: 'show-tab', tab: TAB }]]
  },
  { name: 'toggle-list-layout', command: { type: 'toggle-list-layout' }, menu: [own({ type: 'toggle-list-layout' })], palette: [['post', { kind: 'toggle-list-layout' }]] },
  // New chat and Reopen: the chat pane runs the menu's and the palette's the same way.
  { name: 'new-chat', command: { type: 'new-chat' }, menu: [own({ type: 'new-chat' })], palette: [['post', { kind: 'chat', command: { type: 'new-chat' } }]] },
  // Go to turn, Previous / Next turn: the chat pane hands them to the active chat's turn rail, from either origin.
  { name: 'go-to-turn', command: { type: 'go-to-turn' }, menu: [own({ type: 'go-to-turn' })], palette: [['post', { kind: 'chat', command: { type: 'go-to-turn' } }]] },
  {
    name: 'step-turn',
    command: { type: 'step-turn', offset: -1 },
    menu: [own({ type: 'step-turn', offset: -1 })],
    palette: [['post', { kind: 'chat', command: { type: 'step-turn', offset: -1 } }]]
  },
  {
    name: 'reopen-chat',
    command: { type: 'reopen-chat', chatId: C2 },
    menu: [own({ type: 'reopen-chat', chatId: C2 })],
    palette: [['post', { kind: 'chat', command: { type: 'reopen-chat', chatId: C2 } }]]
  },

  // ⌘→ / ⌘← (macOS): the next / previous chat, but the caret's in a text field that holds text.
  { name: 'cycle-chat by its arrow', command: { type: 'cycle-chat', offset: 1, arrow: true }, menu: [own({ type: 'cycle-chat', offset: 1 })] },
  { name: 'cycle-chat by its arrow, in a field with text', command: { type: 'cycle-chat', offset: -1, arrow: true }, state: { fieldWithText: true }, menu: [] },

  // The menu only.
  { name: 'find-use-selection', command: { type: 'find-use-selection' }, menu: [['find.command', { type: 'find-use-selection' }]] },
  { name: 'palette', command: { type: 'palette' }, menu: [['togglePalette']], palette: [['togglePalette']] },
  { name: 'palette, the keyboard in a page', command: { type: 'palette', page: true }, menu: [['togglePalette', true]] },
  { name: 'go-to-session', command: { type: 'go-to-session', index: 2 }, menu: [['goToSession', 2]] },
  { name: 'open-notification', command: { type: 'open-notification', id: 'n1' }, menu: [['showNotifications', 'n1']] },
  { name: 'zoom, a browser focused', command: { type: 'zoom', direction: 'in' }, state: { focusedBrowser: B1 }, menu: [['browsers.zoom', B1, 'in']] },
  { name: 'zoom, no browser focused', command: { type: 'zoom', direction: 'out' }, menu: [['system.zoomApp', 'out']] },
  {
    name: 'edit-history, the find row takes it',
    command: { type: 'edit-history', action: 'undo' },
    state: { findTakes: true },
    menu: [['find.forward', 'undo']]
  },
  {
    name: "edit-history, an app's page focused",
    command: { type: 'edit-history', action: 'undo' },
    state: { appTakes: true, editor: { isDestroyed: false, isEditable: true } },
    menu: [['find.forward', 'undo'], ['appHistory', 'undo']]
  },
  {
    name: 'edit-history, an editor focused',
    command: { type: 'edit-history', action: 'redo' },
    state: { editor: { isDestroyed: false, isEditable: true } },
    menu: [['find.forward', 'redo'], ['appHistory', 'redo'], ['editor.redo']]
  },
  {
    name: 'edit-history, a read-only editor',
    command: { type: 'edit-history', action: 'undo' },
    state: { editor: { isDestroyed: false, isEditable: false } },
    menu: [['find.forward', 'undo'], ['appHistory', 'undo']]
  },
  {
    name: 'edit-history, a destroyed editor',
    command: { type: 'edit-history', action: 'undo' },
    state: { editor: { isDestroyed: true, isEditable: true } },
    menu: [['find.forward', 'undo'], ['appHistory', 'undo'], ['system.editHistory', 'undo']]
  },
  { name: 'edit-history, no editor', command: { type: 'edit-history', action: 'undo' }, menu: [['find.forward', 'undo'], ['appHistory', 'undo'], ['system.editHistory', 'undo']] },
  // The session's own, posted as they are from either.
  ...(
    [
      { type: 'close-chat' },
      { type: 'cycle-chat', offset: 1 },
      { type: 'show-browser' },
      { type: 'new-browser-tab' },
      { type: 'toggle-devtools' },
      { type: 'close-browser-tab' },
      { type: 'cycle-browser-tab', offset: -1 },
      { type: 'focus-address' },
      { type: 'toggle-terminal' },
      { type: 'run' }
    ] as const
  ).map((command): Row => ({ name: command.type, command, menu: [own(command)], palette: [own(command)] })),

  // The dictate key: to the active chat, from either, while the session is on screen, gated or not.
  { name: 'dictate', command: { type: 'dictate', press: 'down' }, menu: [own({ type: 'dictate', press: 'down' })], palette: [own({ type: 'dictate', press: 'down' })] },
  { name: 'dictate off the session screen', command: { type: 'dictate', press: 'toggle' }, state: { onSessionScreen: false, composerOnScreen: false }, menu: [], palette: [] },
  {
    name: 'dictate on the new session page',
    command: { type: 'dictate', press: 'down' },
    state: { onSessionScreen: false },
    menu: [own({ type: 'dictate', press: 'down' })],
    palette: [own({ type: 'dictate', press: 'down' })]
  },
  {
    name: 'dictate behind the setup gate',
    command: { type: 'dictate', press: 'up', heldMs: 400 },
    state: { gated: true },
    menu: [own({ type: 'dictate', press: 'up', heldMs: 400 })],
    palette: [own({ type: 'dictate', press: 'up', heldMs: 400 })]
  },

  // The palette only.
  { name: 'notifications', command: { type: 'notifications' }, palette: [['showNotifications']] },
  { name: 'routines', command: { type: 'routines' }, palette: [['showRoutines']] },
  { name: 'new-routine', command: { type: 'new-routine' }, palette: [['newRoutine']] },
  { name: 'open-app', command: { type: 'open-app', installation: 'i1' }, palette: [['showApp', 'i1']] },
  { name: 'toggle-theme (dark)', command: { type: 'toggle-theme' }, palette: [['setTheme', 'light']] },
  { name: 'toggle-theme (light)', command: { type: 'toggle-theme' }, state: { dark: false }, palette: [['setTheme', 'dark']] },
  { name: 'refresh-agents', command: { type: 'refresh-agents' }, palette: [['refreshAgents']] },
  { name: 'session-action', command: { type: 'session-action', action: 'rename', session: SESSION }, palette: [['sessionAction', 'rename', SESSION]] },
  { name: 'compose', command: { type: 'compose', text: '/renshi:draft ' }, palette: [['post', { kind: 'compose', text: '/renshi:draft ' }]] },
  {
    name: 'compose after the draft',
    command: { type: 'compose', text: 'rebase', append: true },
    palette: [['post', { kind: 'compose', text: 'rebase', append: true }]]
  },
  { name: 'new-session-with', command: { type: 'new-session-with', text: 'rebase' }, palette: [['newSessionWith', 'rebase']] },
  { name: 'show-chat', command: { type: 'show-chat', chatId: C2 }, palette: [['post', { kind: 'show-chat', chatId: C2 }]] },
  { name: 'open-terminal', command: { type: 'open-terminal' }, palette: [['post', { kind: 'open-terminal' }]] },
  { name: 'open-view', command: { type: 'open-view', value: 'app:v1' }, palette: [['post', { kind: 'open-view', value: 'app:v1' }]] },
  { name: 'open-artifact', command: { type: 'open-artifact', id: 'a1' }, palette: [['post', { kind: 'open-artifact', id: 'a1' }]] },
  { name: 'reload-page', command: { type: 'reload-page' }, palette: [['post', { kind: 'reload-browser' }]] },
  { name: 'find-in-page', command: { type: 'find-in-page' }, palette: [['post', { kind: 'find-in-page' }]] },
  // An app page's command and its keys' sheet, by the place the palette opened on (on or off the session's screen).
  { name: 'app-command', command: { type: 'app-command', place: 'p1', id: 'archive' }, palette: [['runAppCommand', 'p1', 'archive']] },
  { name: 'app-command off a session', command: { type: 'app-command', place: 'p1', id: 'archive' }, state: { activeId: null, onSessionScreen: false }, palette: [['runAppCommand', 'p1', 'archive']] },
  { name: 'app-shortcuts', command: { type: 'app-shortcuts', place: 'p1' }, palette: [['showAppShortcuts', 'p1']] }
]

describe('dispatch: the origin table', () => {
  for (const row of ROWS) {
    for (const origin of ['menu', 'palette'] as const) {
      const expected = row[origin]
      if (expected) it(`${row.name} from the ${origin}`, () => expect(run(row.command, origin, row.state)).toEqual(expected))
    }
  }
})

// The setup gate (git or an agent missing) and the onboarding hold the menu's commands that App runs, except Settings,
// zoom and Edit › Undo / Redo. Nothing else changes with it: the palette is not gated, and the session's own commands
// (SessionView's and WorkspacePanel's, which never reached App's switch) are posted all the same.
describe('dispatch: the setup gate', () => {
  const gated: State = { gated: true, chat: { id: C1, status: 'running' } }
  const held: PaletteCommand[] = [
    { type: 'save-file' },
    { type: 'find' },
    { type: 'find-step', offset: 1 },
    { type: 'find-use-selection' },
    { type: 'new-session' },
    { type: 'palette' },
    { type: 'toggle-sidebar' },
    { type: 'export-report' },
    { type: 'open-in' },
    { type: 'stop-agent' },
    { type: 'previous-session' },
    { type: 'next-session' },
    { type: 'go-to-session', index: 0 },
    { type: 'open-session', sessionId: 's2' },
    { type: 'open-notification', id: 'n1' },
    { type: 'add-project' },
    { type: 'clone-repo' },
    { type: 'toggle-bookmarks-bar' },
    { type: 'take-screenshot' },
    { type: 'comment-element' },
    { type: 'toggle-recording' }
  ]
  for (const command of held) {
    it(`holds the menu's ${command.type}`, () => expect(run(command, 'menu', gated)).toEqual([]))
    it(`lets the palette's ${command.type} through`, () => expect(run(command, 'palette', gated)).toEqual(run(command, 'palette', { ...gated, gated: false })))
  }
  for (const command of [
    { type: 'new-chat' },
    { type: 'close-chat' },
    { type: 'show-workspace-tab', tab: TAB },
    { type: 'toggle-terminal' },
    { type: 'print-page' }
  ] satisfies PaletteCommand[])
    it(`posts the menu's ${command.type} all the same`, () => expect(run(command, 'menu', gated)).toEqual([own(command)]))
  it("lets the menu's settings through", () => expect(run({ type: 'settings' }, 'menu', gated)).toEqual([['showSettings']]))
  it("lets the menu's send feedback through", () =>
    expect(run({ type: 'send-feedback', entry: 'menu-feedback' }, 'menu', gated)).toEqual([['openFeedback', 'menu-feedback']]))
  it("lets the menu's zoom through", () => expect(run({ type: 'zoom', direction: 'reset' }, 'menu', gated)).toEqual([['system.zoomApp', 'reset']]))
  it("lets the menu's edit-history through", () =>
    expect(run({ type: 'edit-history', action: 'undo' }, 'menu', gated)).toEqual([['find.forward', 'undo'], ['appHistory', 'undo'], ['system.editHistory', 'undo']]))
})
