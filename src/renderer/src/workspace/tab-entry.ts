import type { ReactNode } from 'react'
import type { Settings } from '../../../shared/app-settings'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta, SessionData } from '../../../shared/core/sessions'
import type { WorkspaceTab } from '../../../shared/core/workspace'

/**
 * What a fixed tab of the session workspace is: one entry per tab, composed in ./tabs.ts (a feature exports its
 * entry from its renderer side; the others are in ./core-tabs.tsx). Its id, label and place in the launcher are
 * shared/core/workspace-tabs.ts', the keys that show it the `SHORTCUTS` entry whose command shows it (the menu's).
 * Features may import this file, never ./tabs.ts.
 */
export interface WorkspaceTabEntry<C extends WorkspaceTabContext = WorkspaceTabContext, Id extends WorkspaceTab = WorkspaceTab> {
  id: Id
  /** Whether the session has this tab; always when unset. */
  available?: (session: TabSession) => boolean
  /**
   * Whether the launcher and the + menu offer it (it holds something, or the user can start something there); always
   * when unset. Unlike `available`, its pill, shortcut and the palette still reach it.
   */
  offered?: (session: OfferedSession) => boolean
  /** Its content stacks vertically (`flex-col`) rather than side by side. */
  column?: boolean
  // Function components (not ComponentType, whose class form would make C invariant): an entry written for the
  // context every tab gets fits a registry whose context has more.
  /** The tab's content, mounted while it is on screen. */
  Panel: (props: WorkspaceTabPanelProps<C>) => ReactNode
  /** How an item shown in this tab (a chat attachment, "Show diff", a palette request) becomes its selection; no selection when unset. */
  select?: (item: RevealItem) => Partial<TabSelection>
  /** Asked before the user's × closes its pill (Files: its unsaved edits); closes at once when unset. */
  mayClose?: (sessionId: string) => Promise<boolean>
}

/**
 * The session on screen as the tabs read it: no transcripts, so that a streamed item does not render the workspace
 * (what it derives from them comes as its own field: `sent`).
 */
export type WorkspaceSession = Pick<SessionData, 'meta' | 'artifacts' | 'agentArtifacts' | 'comments'>

/** What decides whether a session has a tab. */
export interface TabSession {
  data: WorkspaceSession
  project: Project | undefined
  /** The installed apps (the test tabs stand in for the Testing app only while it cannot start). */
  apps: Settings['apps']
}

/** What decides whether the launcher and the + menu offer a tab. */
export interface OfferedSession extends TabSession {
  /** Whether the session folder is under git; undefined until known. */
  git: boolean | undefined
}

/** What every tab's content gets from the workspace. */
export interface WorkspaceTabContext {
  /** The session on screen. */
  data: WorkspaceSession
  /** Its active chat (attachments go to its next message). */
  chat: ChatMeta
  /** The ids attached to that chat's next message. */
  attached: string[]
  /** The ids already sent with a message, in any chat. */
  sent: Set<string>
  /** The workspace is under 500 px (`STACKED_BELOW`): a list fills the tab, so no hide button. */
  narrow: boolean
  /** Shows a tab. */
  showTab: (tab: WorkspaceTab) => void
  /** Shows a tab with an item selected in it (see `WorkspaceTabEntry.select`). */
  reveal: (tab: WorkspaceTab, item?: RevealItem) => void
}

export interface WorkspaceTabPanelProps<C extends WorkspaceTabContext = WorkspaceTabContext> {
  ctx: C
  /** This tab's selection, kept by the workspace while another tab shows. */
  selection: TabSelection
  /** The user picked an item in the tab. */
  onSelect: (id: string | null) => void
}

/** The item a tab shows: an id, and in a folder what to open inside it ('' = the folder itself). */
export interface RevealItem {
  id: string
  file?: string
  /** Files: the line to show in it. */
  line?: number
  /** Files: it is a folder, opened in the tree. */
  folder?: boolean
}

export interface TabSelection {
  /** The item selected. */
  selected: string | null
  /** A file or folder to open inside a folder item: a new object per request. */
  open: { id: string; file: string } | null
  /** Files: a line of the selected file, or a folder of the tree, to show once: a new object per request. */
  goTo?: { path: string; line: number } | { folder: string }
}

export const NO_SELECTION: TabSelection = { selected: null, open: null }

/** `select` of a tab listing items: the item becomes the selected one. */
export const selectItem = (item: RevealItem): Partial<TabSelection> => ({ selected: item.id })

/** `select` of a tab listing folder items: the item, and what to open inside it when the request says. */
export const selectItemAndFile = (item: RevealItem): Partial<TabSelection> =>
  item.file === undefined ? { selected: item.id } : { selected: item.id, open: { id: item.id, file: item.file } }

/**
 * Tabs a feature adds to a session's workspace while Renshi runs, among the fixed ones in the launcher and the + menu,
 * before Files (the apps' views placed in sessions, the apps' pages opened in this one). ./tabs.ts lists them in `DYNAMIC_WORKSPACE_TABS`; a
 * pill shows one by its value.
 */
export interface DynamicWorkspaceTabs {
  /** The session's tabs of this kind, in launcher order. */
  tabs: (session: { id: string; project: string; settings: Settings }) => DynamicWorkspaceTab[]
  /** Says when they change other than with the settings (with `version`, a value that changes each time). */
  subscribe?: (listener: () => void) => () => void
  version?: () => number
}

export interface DynamicWorkspaceTab {
  /** Its value, unique in the workspace: its pill's key (`app:<view id>`, `app:page:<id>`). */
  value: string
  /** Its name (the launcher, the + menu, its pill's accessible name). */
  name: string
  /** The app it belongs to (the palette's grey word). */
  app: string
  /** What its app does, in its words: the palette finds it by them too. */
  description?: string
  /** Its mark, before its name; `shown` on the pill shown (an app's logo then in full colour). */
  icon: (shown?: boolean) => ReactNode
  /** Its name on its pill (or a field renaming it). */
  label: () => ReactNode
  /** Its pill's context menu items. */
  menu: () => ReactNode
  /** Renames it in place on its pill (double-click, F2); a tab that is not saved has no name of its own. */
  rename?: () => void
  /** Open only, never listed: the launcher, the + menu and the palette leave it out. */
  unlisted?: boolean
  /**
   * Why it cannot open in this session ("Needs a Git repository"): never a pill, nor in the launcher or the + menu; the
   * palette lists it greyed with this reason. Its value is not a pill's.
   */
  unavailable?: string
  /**
   * Its app gets the session it shows in (manifest `"session": true`, Testing): on the new session page it is a greyed
   * row, opening once the first message has made the session.
   */
  needsSession?: boolean
  /** The user closed its pill. */
  onClosed?: () => void
  /** Its content while it shows. */
  panel: () => ReactNode
}
