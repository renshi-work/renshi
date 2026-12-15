import type { ComponentType } from 'react'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  BookmarkIcon,
  BugIcon,
  MessageSquareIcon,
  CopyIcon,
  GitBranchIcon,
  HistoryIcon,
  Maximize2Icon,
  StarIcon,
  CameraIcon,
  CircleDotIcon,
  DownloadIcon,
  FileTextIcon,
  FileUpIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  LayoutDashboardIcon,
  ListIcon,
  StoreIcon,
  SparklesIcon,
  MailIcon,
  MailOpenIcon,
  MessageSquarePlusIcon,
  PanelLeftIcon,
  PanelTopIcon,
  PencilIcon,
  RefreshCwIcon,
  PrinterIcon,
  RotateCwIcon,
  SearchIcon,
  SquareIcon,
  SquarePenIcon,
  SunMoonIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon
} from 'lucide-react'
import { activeChat, closedChats, sessionRunning, sessionStatus } from '../../../shared/chats'
import { preferredOpenInApp } from '../../../features/open-in/shared'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import type { AgentArtifact } from '../../../features/agent-artifacts/shared'
import type { Project } from '../../../shared/core/projects'
import { worktreeBranch, type SessionMeta } from '../../../shared/core/sessions'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut
} from '@renshi/design/components/command'
import { SessionStatusIcon } from '@/sidebar/SessionStatus'
import { FindingStat } from '../../../features/findings/renderer'
import { useListLayout, useListLayoutToggleable } from '@/workspace/list-tab'
import { useOpenInApps } from '../../../features/open-in/renderer'
import { useSettings } from '@/hooks/use-settings'
import { useFeedbackAvailable } from '../../../features/feedback/renderer'
import { projectLocation } from '../../../features/onboarding/renderer'
import { DRAFT_TEST_CASES_SKILL, canDraftTestCases, skillCommand } from '../../../features/skills/renderer'
import { chatProfile, draftsTestCases, sessionHasReport } from '../../../shared/profiles'
import { providerName } from '../../../features/agents/shared'
import { orderedSessions, projectName, sidebarSessions } from '@/lib/sessions'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import type { PaletteCommand } from '@/commands/dispatch'
import { SETTINGS_PAGES } from '@/settings/pages'
import { FILE_MANAGER } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'

interface Action {
  label: string
  icon: ComponentType
  shortcut?: string
  command: PaletteCommand
  keywords?: string[]
}

/** Every session, settled ones included, in the sidebar's order: the list, Working, then Settled. */
function paletteSessions(sessions: SessionMeta[]): SessionMeta[] {
  const { list, working, settled } = sidebarSessions(sessions, [], { project: null, query: '' })
  return [...list, ...working, ...settled]
}

export function CommandPalette({
  open,
  onOpenChange,
  sessions,
  project,
  projects,
  active,
  artifacts = [],
  onOpenSession,
  onCommand
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessions: SessionMeta[]
  /** The project chosen in the sidebar's chip, which ⌘1…⌘9 follow (null: All projects). */
  project: string | null
  /** Most recently used first. */
  projects: Project[]
  /** The session on screen, if any; enables the session actions. */
  active: SessionMeta | null
  /** The active session's agent artifacts. */
  artifacts?: AgentArtifact[]
  onOpenSession: (id: string) => void
  onCommand: (command: PaletteCommand) => void
}) {
  const settings = useSettings()
  const feedback = useFeedbackAvailable()
  // ⌘1…⌘9: the sidebar's first nine cards.
  const shortcutOf = new Map(orderedSessions(sessions, project).slice(0, 9).map((s, i) => [s.id, i + 1]))
  const activeChatMeta = active ? activeChat(active) : null
  const canDraft = !!active && !!activeChatMeta && canDraftTestCases(settings, active.project) && draftsTestCases(chatProfile(settings, activeChatMeta))
  const openInApps = useOpenInApps()
  const preferred = preferredOpenInApp(openInApps, settings.openInApp)
  const listLayout = useListLayout()
  const canToggleLayout = useListLayoutToggleable()
  const run = (fn: () => void) => () => {
    onOpenChange(false)
    fn()
  }

  const sessionActions: Action[] = active
    ? [
        {
          label: 'New chat',
          icon: MessageSquarePlusIcon,
          shortcut: SHORTCUTS.newChat.keys,
          command: { type: 'new-chat' },
          keywords: ['tab', 'agent', 'conversation']
        },
        {
          label: 'Copy last answer',
          icon: CopyIcon,
          command: { type: 'copy-last-answer' },
          keywords: ['clipboard', 'reply', 'response', 'markdown']
        },
        {
          label: 'New chat from last answer',
          icon: GitBranchIcon,
          command: { type: 'branch-last-answer' },
          keywords: ['branch', 'fork', 'tab', 'conversation']
        },
        // The active chat's turn rail: its list of turns, a step to the previous / next message the user sent.
        ...(activeChatMeta
          ? ([
              { label: SHORTCUTS.goToTurn.label, icon: ListIcon, shortcut: SHORTCUTS.goToTurn.keys, command: SHORTCUTS.goToTurn.command, keywords: ['message', 'jump', 'thread', 'search'] },
              { label: SHORTCUTS.previousTurn.label, icon: ArrowUpIcon, shortcut: SHORTCUTS.previousTurn.keys, command: SHORTCUTS.previousTurn.command, keywords: ['message', 'scroll', 'thread', 'up'] },
              { label: SHORTCUTS.nextTurn.label, icon: ArrowDownIcon, shortcut: SHORTCUTS.nextTurn.keys, command: SHORTCUTS.nextTurn.command, keywords: ['message', 'scroll', 'thread', 'down'] }
            ] satisfies Action[])
          : []),
        ...closedChats(active).map(
          (c): Action => ({
            label: `Reopen ${c.name}`,
            icon: HistoryIcon,
            command: { type: 'reopen-chat', chatId: c.id },
            keywords: ['closed chat', 'tab', 'restore']
          })
        ),
        ...(sessionRunning(active)
          ? [{ label: 'Stop agent', icon: SquareIcon, shortcut: 'mod+.', command: { type: 'stop-agent' } } as Action]
          : []),
        {
          label: `Open in ${preferred?.name ?? FILE_MANAGER}`,
          icon: SquareArrowOutUpRightIcon,
          shortcut: SHORTCUTS.openIn.keys,
          command: { type: 'open-in' },
          keywords: ['editor', 'finder', 'terminal', 'reveal']
        },
        ...openInApps
          .filter((app) => app.id !== preferred?.id)
          .map((app): Action => ({
            label: `Open in ${app.name}`,
            icon: SquareArrowOutUpRightIcon,
            command: { type: 'open-in', appId: app.id },
            keywords: ['editor', 'terminal']
          })),
        ...(canDraft && activeChatMeta
          ? [
              {
                label: 'Draft test cases…',
                icon: SparklesIcon,
                command: { type: 'compose', text: skillCommand(activeChatMeta.provider, DRAFT_TEST_CASES_SKILL) },
                keywords: ['skill', 'artifact', 'test cases', 'given when then']
              } as Action
            ]
          : []),
        { label: 'Show artifacts', icon: FileTextIcon, shortcut: SHORTCUTS.showArtifacts.keys, command: { type: 'show-workspace-tab', tab: 'artifacts' }, keywords: ['documents', 'agent'] },
        ...(canToggleLayout
          ? [
              {
                label: listLayout === 'tree' ? 'List on top' : 'List on the side',
                icon: listLayout === 'tree' ? PanelTopIcon : PanelLeftIcon,
                shortcut: SHORTCUTS.toggleListLayout.keys,
                command: { type: 'toggle-list-layout' },
                keywords: ['artifacts', 'uploads', 'horizontal', 'vertical', 'tree', 'strip', 'layout']
              } as Action
            ]
          : []),
        { label: 'Show uploads', icon: FileUpIcon, shortcut: SHORTCUTS.showUploads.keys, command: { type: 'show-workspace-tab', tab: 'uploads' }, keywords: ['files', 'attachments', 'images', 'pasted'] },
        // The browser's actions and tabs, for a chat that has it.
        ...(activeChatMeta && chatProfile(settings, activeChatMeta).tools.browser
          ? ([
              { label: 'Show captures', icon: CameraIcon, shortcut: SHORTCUTS.showCaptures.keys, command: { type: 'show-workspace-tab', tab: 'captures' }, keywords: ['recordings', 'comments', 'screenshots'] },
              { label: 'Show downloads', icon: DownloadIcon, shortcut: SHORTCUTS.showDownloads.keys, command: { type: 'show-workspace-tab', tab: 'downloads' }, keywords: ['files', 'browser'] },
              { label: 'Comment on an element', icon: MessageSquarePlusIcon, shortcut: SHORTCUTS.commentElement.keys, command: { type: 'comment-element' }, keywords: ['browser', 'pick', 'feedback', 'annotate'] },
              { label: 'Take screenshot', icon: CameraIcon, shortcut: SHORTCUTS.takeScreenshot.keys, command: { type: 'take-screenshot' }, keywords: ['browser', 'capture', 'image', 'picture'] },
              { label: 'Start or stop recording', icon: CircleDotIcon, shortcut: SHORTCUTS.toggleRecording.keys, command: { type: 'toggle-recording' }, keywords: ['browser', 'record', 'steps', 'video'] },
              { label: 'Reload page', icon: RotateCwIcon, command: { type: 'reload-page' }, keywords: ['browser', 'refresh'] },
              { label: 'Find in page', icon: SearchIcon, shortcut: SHORTCUTS.find.keys, command: { type: 'find-in-page' }, keywords: ['browser', 'search', 'text'] },
              { label: 'Print page', icon: PrinterIcon, shortcut: SHORTCUTS.printPage.keys, command: { type: 'print-page' }, keywords: ['browser', 'pdf'] },
              { label: 'Browser history', icon: HistoryIcon, shortcut: SHORTCUTS.browserHistory.keys, command: { type: 'browser-history' }, keywords: ['browser', 'visited', 'pages'] },
              { label: 'Bookmark this page', icon: StarIcon, shortcut: SHORTCUTS.bookmarkPage.keys, command: { type: 'bookmark-page' }, keywords: ['browser', 'favorite', 'save', 'pin'] },
              { label: 'Browser full screen', icon: Maximize2Icon, shortcut: SHORTCUTS.browserFullScreen.keys, command: { type: 'browser-full-screen' }, keywords: ['browser', 'maximize', 'expand', 'window', 'fullscreen'] },
              {
                label: settings.bookmarksBar ? 'Hide bookmarks bar' : 'Show bookmarks bar',
                icon: BookmarkIcon,
                shortcut: SHORTCUTS.toggleBookmarksBar.keys,
                command: { type: 'toggle-bookmarks-bar' },
                keywords: ['browser', 'bookmarks', 'favorites']
              }
            ] as Action[])
          : []),
        { label: 'Rename session', icon: PencilIcon, command: { type: 'session-action', action: 'rename', session: active } },
        {
          label: sessionStatus(active).unread ? 'Mark as read' : 'Mark as unread',
          icon: sessionStatus(active).unread ? MailOpenIcon : MailIcon,
          command: { type: 'session-action', action: 'toggle-unread', session: active }
        },
        {
          label: 'Open folder',
          icon: FolderOpenIcon,
          command: { type: 'session-action', action: 'reveal', session: active },
          keywords: ['finder', 'reveal']
        },
        ...(sessionHasReport(settings, active)
          ? [
              {
                label: 'Export report…',
                icon: DownloadIcon,
                shortcut: SHORTCUTS.exportReport.keys,
                command: { type: 'session-action', action: 'export', session: active }
              } as Action
            ]
          : []),
        { label: 'Delete session…', icon: Trash2Icon, command: { type: 'session-action', action: 'delete', session: active } }
      ]
    : []

  const appActions: Action[] = [
    { label: 'New session', icon: SquarePenIcon, shortcut: 'mod+n', command: { type: 'new-session' } },
    { label: 'Notifications', icon: BellIcon, command: { type: 'notifications' }, keywords: ['inbox', 'mentions', 'unread'] },
    { label: 'Marketplace', icon: StoreIcon, command: { type: 'settings', page: 'apps' }, keywords: ['apps', 'install'] },
    ...(settings.apps ?? []).map(
      (a): Action => ({ label: a.name, icon: LayoutDashboardIcon, command: { type: 'open-app', installation: a.id }, keywords: ['app', 'open'] })
    ),
    {
      label: 'Add project folder…',
      icon: FolderPlusIcon,
      shortcut: 'mod+o',
      command: { type: 'add-project' },
      keywords: ['open', 'folder', 'repository']
    },
    {
      label: 'Clone GitHub repository…',
      icon: GlobeIcon,
      shortcut: 'mod+shift+o',
      command: { type: 'clone-repo' },
      keywords: ['git', 'github', 'project']
    },
    { label: 'Toggle sidebar', icon: PanelLeftIcon, shortcut: 'mod+b', command: { type: 'toggle-sidebar' } },
    { label: 'Toggle light/dark theme', icon: SunMoonIcon, command: { type: 'toggle-theme' }, keywords: ['appearance', 'mode'] },
    {
      label: 'Refresh agent status',
      icon: RefreshCwIcon,
      command: { type: 'refresh-agents' },
      keywords: ['claude', 'code', 'codex', 'copilot', 'deepseek', 'login', 'agent']
    },
    // Send feedback (features/feedback), only in a build that can send it.
    ...(feedback
      ? [
          { label: 'Send feedback…', icon: MessageSquareIcon, command: { type: 'send-feedback', entry: 'palette-feedback' }, keywords: ['idea', 'help', 'contact', 'support'] },
          {
            label: 'Report a bug…',
            icon: BugIcon,
            shortcut: SHORTCUTS.reportBug.keys,
            command: { type: 'send-feedback', entry: 'palette-bug' },
            keywords: ['problem', 'issue', 'error', 'help', 'feedback']
          }
        ] satisfies Action[]
      : [])
  ]

  const settingsPages: Action[] = [
    ...SETTINGS_PAGES.map((p) => ({
      label: p.label,
      icon: p.icon,
      shortcut: p.id === 'general' ? 'mod+,' : undefined,
      command: { type: 'settings', page: p.id } as PaletteCommand,
      keywords: ['settings', 'preferences']
    }))
  ]

  const renderActions = (actions: Action[], prefix = '') =>
    actions.map((a) => (
      <CommandItem
        key={`${prefix}${a.label}`}
        value={`${prefix}${a.label}`}
        keywords={a.keywords}
        onSelect={run(() => onCommand(a.command))}
      >
        <a.icon />
        {a.label}
        {a.shortcut && <CommandShortcut>{shortcutLabel(a.shortcut)}</CommandShortcut>}
      </CommandItem>
    ))

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} className="sm:max-w-xl">
      <Command>
        <CommandInput placeholder="Search sessions, projects and actions…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          {active && (
            <CommandGroup heading={active.title}>
              {renderActions(sessionActions)}
              {artifacts.map((a) => (
                <CommandItem
                  key={a.id}
                  value={`artifact ${a.id}`}
                  keywords={[a.title, a.path, 'open artifact', a.type]}
                  onSelect={run(() => onCommand({ type: 'open-artifact', id: a.id }))}
                >
                  {a.type === 'folder' ? <FolderIcon /> : <FileTextIcon />}
                  <span className="truncate">Open artifact: {a.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {sessions.length > 0 && (
            <CommandGroup heading="Sessions">
              {paletteSessions(sessions).map((s) => (
                <CommandItem
                  key={s.id}
                  value={`session ${s.id}`}
                  keywords={[s.title, projectName(s.project), ...s.chats.map((c) => providerName(c.provider)), (s.worktree ? worktreeBranch(s.worktree) : 'project folder')]}
                  onSelect={run(() => onOpenSession(s.id))}
                >
                  <SessionStatusIcon meta={s} />
                  <span className="truncate">{s.title}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <ProjectAvatar path={s.project} />
                    <span className="truncate">{projectName(s.project)}</span>
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    <FindingStat meta={s} />
                    {shortcutOf.has(s.id) && <CommandShortcut className="ml-0">{shortcutLabel(`mod+${shortcutOf.get(s.id)}`)}</CommandShortcut>}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading="Actions">{renderActions(appActions)}</CommandGroup>
          {projects.length > 0 && (
            <CommandGroup heading="New session in project">
              {projects.map((p) => (
                <CommandItem
                  key={p.path}
                  value={`project ${p.path}`}
                  keywords={[p.name, p.github ?? '', 'new session']}
                  onSelect={run(() => onCommand({ type: 'new-session', project: p.path }))}
                >
                  <ProjectAvatar path={p.path} />
                  <span className="truncate">{p.name}</span>
                  <span className="truncate text-muted-foreground">{projectLocation(p)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="Settings">{renderActions(settingsPages, 'Settings: ')}</CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
