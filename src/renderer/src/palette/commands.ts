import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookmarkIcon,
  BugIcon,
  CameraIcon,
  CircleDotIcon,
  CodeIcon,
  DownloadIcon,
  FolderPlusIcon,
  GlobeIcon,
  HistoryIcon,
  LinkIcon,
  ListIcon,
  Maximize2Icon,
  MessageSquarePlusIcon,
  MicIcon,
  PanelLeftIcon,
  PlusIcon,
  PrinterIcon,
  ReplaceIcon,
  SaveIcon,
  SearchIcon,
  SettingsIcon,
  SquareArrowOutUpRightIcon,
  SquareIcon,
  SquarePenIcon,
  StarIcon,
  XIcon,
  type LucideIcon
} from 'lucide-react'
import type { SHORTCUTS } from '../../../shared/core/shortcuts'
import type { PaletteCommand } from '@/commands/dispatch'
import type { RowArea } from './rank'

/** What decides which commands make sense now. */
export interface PaletteState {
  /** A session is on screen. */
  session: boolean
  /** The new session page is on screen instead: its browsers take every browser command (`draftTakes`). */
  draft: boolean
  /** Its active chat's agent works. */
  running: boolean
  /** Several chats are open in it. */
  chats: boolean
  /** The active chat can close (`chatClosable`). */
  closable: boolean
  /** The active chat has the browser's tools. */
  browserTools: boolean
  /** A browser is on screen. */
  browserShown: boolean
  /** Something on screen can be searched (`findHost`). */
  find: boolean
  /** A file saved by hand is on screen (`canSaveFile`). */
  save: boolean
  /** The session has findings, or a chat that records them. */
  report: boolean
  /** The list on screen can move or hide. */
  layout: boolean
  /** This build can send feedback. */
  feedback: boolean
}

interface CommandInfo {
  icon: LucideIcon
  area: RowArea
  keywords?: string[]
  /** Its name here, when not the shortcut table's. */
  label?: string
  /** What the palette runs, when not the shortcut's command. */
  command?: PaletteCommand
  /** Listed only then; always without it. */
  when?: (state: PaletteState) => boolean
}

/** A shortcut whose row is built elsewhere (palette/rows.tsx: the workspace's views, the terminal, Run) or which the palette does not list. */
const ELSEWHERE = null

const session = (s: PaletteState) => s.session
const browser = (s: PaletteState) => (s.session || s.draft) && s.browserTools
const page = (s: PaletteState) => (s.session || s.draft) && s.browserShown

/**
 * The palette's row for every shortcut: one missing here fails typecheck, so a command with a key is always found by
 * its name and its key. In the order equal matches are listed.
 */
export const SHORTCUT_COMMANDS: Record<keyof typeof SHORTCUTS, CommandInfo | null> = {
  nextChat: { icon: ArrowRightIcon, area: 'chat', when: (s) => s.chats },
  previousChat: { icon: ArrowLeftIcon, area: 'chat', when: (s) => s.chats },
  newChat: { icon: MessageSquarePlusIcon, area: 'chat', keywords: ['tab', 'agent', 'conversation'], when: session },
  closeChat: { icon: XIcon, area: 'chat', when: (s) => s.session && s.closable },
  stopAgent: { icon: SquareIcon, area: 'chat', keywords: ['interrupt', 'cancel'], when: (s) => s.session && s.running },
  dictate: { icon: MicIcon, area: 'chat', keywords: ['voice', 'speech', 'microphone', 'talk', 'transcribe'], when: session },
  nextTurn: { icon: ArrowDownIcon, area: 'chat', keywords: ['message', 'scroll', 'thread', 'down'], when: session },
  previousTurn: { icon: ArrowUpIcon, area: 'chat', keywords: ['message', 'scroll', 'thread', 'up'], when: session },
  goToTurn: { icon: ListIcon, area: 'chat', label: 'Go to turn…', keywords: ['message', 'jump', 'thread', 'search'], when: session },
  newSession: { icon: SquarePenIcon, area: 'app' },
  addProject: { icon: FolderPlusIcon, area: 'app', label: 'Add project folder…', keywords: ['open', 'folder', 'repository'] },
  cloneRepo: { icon: GlobeIcon, area: 'app', label: 'Clone GitHub repository…', keywords: ['git', 'github', 'project'] },
  settings: { icon: SettingsIcon, area: 'app', keywords: ['preferences'] },
  toggleSidebar: { icon: PanelLeftIcon, area: 'app' },
  nextSession: { icon: ArrowDownIcon, area: 'sessions' },
  previousSession: { icon: ArrowUpIcon, area: 'sessions' },
  searchSessions: { icon: SearchIcon, area: 'sessions' },
  find: { icon: SearchIcon, area: 'document', keywords: ['search', 'text', 'page'], when: (s) => s.find && !s.browserShown },
  findReplace: { icon: ReplaceIcon, area: 'document', keywords: ['search', 'text'], when: (s) => s.find && !s.browserShown },
  findNext: { icon: ArrowDownIcon, area: 'document', when: (s) => s.find },
  findPrevious: { icon: ArrowUpIcon, area: 'document', when: (s) => s.find },
  saveFile: { icon: SaveIcon, area: 'document', keywords: ['write', 'disk'], when: (s) => s.save },
  toggleListLayout: { icon: PanelLeftIcon, area: 'workspace', keywords: ['artifacts', 'uploads', 'tree', 'layout', 'files', 'hide', 'show', 'sidebar'], when: (s) => s.session && s.layout },
  newBrowserTab: { icon: PlusIcon, area: 'browser', when: browser },
  closeBrowserTab: { icon: XIcon, area: 'browser', when: page },
  nextBrowserTab: { icon: ArrowRightIcon, area: 'browser', when: page },
  previousBrowserTab: { icon: ArrowLeftIcon, area: 'browser', when: page },
  takeScreenshot: { icon: CameraIcon, area: 'browser', keywords: ['browser', 'capture', 'image', 'picture'], when: browser },
  commentElement: { icon: MessageSquarePlusIcon, area: 'browser', keywords: ['browser', 'pick', 'feedback', 'annotate'], when: browser },
  toggleRecording: { icon: CircleDotIcon, area: 'browser', keywords: ['browser', 'record', 'steps', 'video'], when: browser },
  // The page's selection: the palette's field would have taken the focus from it.
  addSelectionToChat: ELSEWHERE,
  focusAddress: { icon: LinkIcon, area: 'browser', keywords: ['address', 'url'], when: page },
  printPage: { icon: PrinterIcon, area: 'browser', keywords: ['browser', 'pdf'], when: browser },
  browserHistory: { icon: HistoryIcon, area: 'browser', keywords: ['visited', 'pages'], when: browser },
  bookmarkPage: { icon: StarIcon, area: 'browser', keywords: ['browser', 'favorite', 'save', 'pin'], when: browser },
  toggleBookmarksBar: { icon: BookmarkIcon, area: 'browser', keywords: ['favorites'], when: browser },
  browserFullScreen: { icon: Maximize2Icon, area: 'browser', keywords: ['maximize', 'expand', 'window', 'fullscreen'], when: browser },
  toggleDevtools: { icon: CodeIcon, area: 'browser', keywords: ['inspect', 'console'], when: browser },
  exportReport: { icon: DownloadIcon, area: 'session', label: 'Export report…', when: (s) => s.session && s.report },
  reportBug: {
    icon: BugIcon,
    area: 'app',
    label: 'Report a bug…',
    keywords: ['problem', 'issue', 'error', 'help', 'feedback'],
    command: { type: 'send-feedback', entry: 'palette-bug' },
    when: (s) => s.feedback
  },
  openIn: { icon: SquareArrowOutUpRightIcon, area: 'session', keywords: ['editor', 'finder', 'terminal', 'reveal'], when: session },
  showBrowser: ELSEWHERE,
  showChanges: ELSEWHERE,
  showFiles: ELSEWHERE,
  showArtifacts: ELSEWHERE,
  showCaptures: ELSEWHERE,
  showDownloads: ELSEWHERE,
  showUploads: ELSEWHERE,
  showNotes: ELSEWHERE,
  showContext: ELSEWHERE,
  toggleTerminal: ELSEWHERE,
  run: ELSEWHERE,
  // The palette is open; what is selected in the page is gone with the focus.
  palette: ELSEWHERE,
  findUseSelection: ELSEWHERE
}
