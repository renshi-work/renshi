import {
  AlarmClockIcon,
  AlarmClockPlusIcon,
  BellIcon,
  CommandIcon,
  CopyIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  MailIcon,
  MailOpenIcon,
  MessageSquareIcon,
  PanelLeftCloseIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCwIcon,
  SearchIcon,
  SparklesIcon,
  SquareArrowOutUpRightIcon,
  StoreIcon,
  SunMoonIcon,
  Trash2Icon
} from 'lucide-react'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { ReactNode } from 'react'
import type { AgentArtifact } from '../../../features/agent-artifacts/shared'
import type { AppPlace } from '../../../features/apps/renderer'
import { providerName } from '../../../features/agents/shared'
import { preferredOpenInApp, type OpenInApp } from '../../../features/open-in/shared'
import type { Settings } from '../../../shared/app-settings'
import { activeChat, chatClosable, closedChats, openChats, sessionStatus } from '../../../shared/chats'
import type { Project } from '../../../shared/core/projects'
import { worktreeBranch, type SessionMeta } from '../../../shared/core/sessions'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { WORKSPACE_TABS, WORKSPACE_TAB_LABELS } from '../../../shared/core/workspace-tabs'
import { chatProfile, hasAppTools, sessionHasReport } from '../../../shared/profiles'
import type { PaletteCommand } from '@/commands/dispatch'
import { ActivityIcon } from '@/components/ActivityIcon'
import { NamedIcon } from '@/components/NamedIcon'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { FILE_MANAGER } from '@/lib/platform'
import { placeName, sessionShortcuts, sidebarSessions, waitsOnUser } from '@/lib/sessions'
import { SETTINGS_PAGES, allSettingRows, pageLabel, rowPage } from '@/settings/pages'
import { SessionStatusIcon } from '@/sidebar/SessionStatus'
import { LaunchItemIcon } from '@/workspace/launch-item'
import { LIST_TOGGLE_LABELS, type ListToggle } from '@/workspace/list-tab'
import { draftWorkspace, launchFooter, launchItems, type LaunchDisabled, type LaunchItem } from '@/workspace/pills'
import { AddSiteViewIcon, listedSiteViews } from '../../../features/browsers/renderer'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import { SHORTCUT_COMMANDS, type PaletteState } from './commands'
import type { PaletteFocus } from './focus'
import type { Rankable, RowArea } from './rank'

/** A row of the palette. */
export interface PaletteRow extends Rankable {
  icon: ReactNode
  /** The grey words after its name: what it is, or where. */
  detail?: string
  /** The project whose letters come before `detail` (a session's, a new session's). */
  project?: string
  /** `detail` says which one it is, not only its kind: shown in every group too. */
  named?: boolean
  /** Why it cannot run here ("Needs a Git repository"): greyed, this said in place of its keys, never picked. */
  unavailable?: string
  /**
   * A row of the new session page that comes with the first message (`launchItems`' reason): greyed like `unavailable`,
   * no words of its own, its group's foot saying why once (`launchFooter`).
   */
  disabled?: LaunchDisabled
  command: PaletteCommand
}

/** What the rows are made from, all of it in memory. */
export interface RowSources {
  settings: Settings
  sessions: SessionMeta[]
  /** The project chosen in the sidebar's chip, which ⌘1…⌘9 follow. */
  chip: string | null
  /** Most recently used first. */
  projects: Project[]
  /** The session on screen. */
  active: SessionMeta | null
  /** The new session page on screen instead (its first message not sent): only what opens on it is listed. */
  newPage?: SessionMeta | null
  artifacts: AgentArtifact[]
  openInApps: OpenInApp[]
  /** The workspace's tabs: those the session lacks, and those its + menu leaves out; the apps' views placed in it. */
  absent: readonly WorkspaceTab[]
  unoffered: readonly WorkspaceTab[]
  views: readonly DynamicWorkspaceTab[]
  /** What the list layout's shortcut would do (its row's name); null: no list to move or hide. */
  listToggle: ListToggle | null
  /** "Draft test cases…": the message that asks for them, when the active chat can. */
  draft?: string
  browserShown: boolean
  /** The browser on screen is on an identity's web page the project has no view of ("Add page as a view"). */
  pageView?: boolean
  find: boolean
  save: boolean
  feedback: boolean
  /** The app's page on screen and what it can do (`useCommands`), if any. */
  page?: AppPlace
}

const AREA_WORDS: Record<RowArea, string> = {
  chat: 'Chat',
  app: 'App',
  page: 'Page',
  sessions: 'Sessions',
  workspace: 'Workspace',
  terminal: 'Workspace',
  browser: 'Browser',
  document: 'Workspace',
  session: 'Session',
  settings: 'Settings'
}

type CommandRow = Omit<PaletteRow, 'kind' | 'area' | 'detail'> & { area: RowArea; detail?: string }
const commandRow = (row: CommandRow): PaletteRow => ({ ...row, kind: 'command', detail: row.detail ?? AREA_WORDS[row.area] })

/** The keys that open a workspace tab (its `show-workspace-tab` shortcut). */
const tabKeys = (tab: WorkspaceTab) => Object.values(SHORTCUTS).find((s) => s.command.type === 'show-workspace-tab' && s.command.tab === tab)?.keys

const TAB_KEYWORDS: Partial<Record<WorkspaceTab, string[]>> = {
  artifacts: ['documents', 'agent'],
  captures: ['recordings', 'comments', 'screenshots'],
  downloads: ['browser'],
  uploads: ['files', 'attachments', 'images', 'pasted'],
  changes: ['git', 'diff', 'commit']
}

const tabRow = (tab: WorkspaceTab): PaletteRow =>
  commandRow({
    id: `view:${tab}`,
    area: 'workspace',
    label: `Open ${WORKSPACE_TAB_LABELS[tab].toLowerCase()}`,
    keywords: [...(TAB_KEYWORDS[tab] ?? []), 'show'],
    keys: tabKeys(tab),
    icon: <LaunchItemIcon item={{ kind: 'tab', tab, key: `tab:${tab}` }} />,
    command: { type: 'show-workspace-tab', tab }
  })

/**
 * The Open group: what the workspace's + menu lists, in its order. On the new session page every row is there too, those
 * that come with the first message `disabled`.
 */
export function openRows({ unoffered, views, settings, active, newPage }: Pick<RowSources, 'unoffered' | 'views' | 'settings' | 'active' | 'newPage'>): PaletteRow[] {
  const session = active ?? newPage
  if (!session) return []
  const runScript = settings.projects[session.project]?.runScript?.trim()
  const siteViews = listedSiteViews(settings, session.project)
  const items = launchItems({ unoffered, appViews: views, siteViews, withRun: !!runScript, ...(session.draft && { draft: draftWorkspace(session.draft) }) })
  const row = (item: LaunchItem<DynamicWorkspaceTab>): PaletteRow => {
    const icon = <LaunchItemIcon item={item} />
    switch (item.kind) {
      case 'new-browser':
        return commandRow({ id: 'view:browser', area: 'workspace', label: SHORTCUTS.showBrowser.label, keywords: ['show', 'page'], keys: SHORTCUTS.showBrowser.keys, icon, command: SHORTCUTS.showBrowser.command })
      case 'tab':
        return tabRow(item.tab)
      case 'app':
        return viewRow(item.view, icon)
      // A site view: a new browser on its identity at its page, every time.
      case 'site-view':
        return commandRow({
          id: `site-view:${item.view.id}`,
          area: 'browser',
          label: `Open ${item.view.name}`,
          keywords: [siteOf(item.view.url), 'view', 'site', 'page', 'browser'],
          detail: 'View',
          icon,
          command: { type: 'open-site-view', id: item.view.id }
        })
      case 'terminal':
        return commandRow({ id: 'view:terminal', area: 'terminal', label: 'Open terminal', keywords: ['shell', 'console', 'show', 'toggle'], keys: SHORTCUTS.toggleTerminal.keys, icon, command: { type: 'open-terminal' } })
      case 'run':
        return commandRow({ id: 'cmd:run', area: 'terminal', label: `Run ${runScript}`, keywords: ['start', 'script'], keys: SHORTCUTS.run.keys, icon, command: SHORTCUTS.run.command })
    }
  }
  return items.map((item) => (item.disabled ? { ...row(item), disabled: item.disabled } : row(item)))
}

/** A site view's host, a word to find it by. */
function siteOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/**
 * "Open ‹view›": found by its name, its app's and what its app does. The app's name is its grey word, unless the view
 * has that name. One that cannot open in this session (`unavailable`) says why, greyed.
 */
function viewRow(view: DynamicWorkspaceTab, icon: ReactNode): PaletteRow {
  const named = view.name !== view.app
  return commandRow({
    id: `view:${view.value}`,
    area: 'workspace',
    label: `Open ${view.name}`,
    keywords: [view.app, ...(view.description ? [view.description] : []), 'show', 'view'],
    ...(named ? { detail: view.app, named: true } : { detail: '' }),
    ...(view.unavailable && { unavailable: view.unavailable }),
    icon,
    command: { type: 'open-view', value: view.value }
  })
}

/** The views placed in this session's project that its app cannot show here: found by name, greyed, saying why. */
const unavailableViewRows = ({ active, newPage, views }: Pick<RowSources, 'active' | 'newPage' | 'views'>): PaletteRow[] =>
  active || newPage ? views.filter((view) => view.unavailable).map((view) => viewRow(view, view.icon())) : []

/** A page's row ids: by its installation (a preview's by its app's name) and group, stable for the recent picks. */
const pageRowId = (page: AppPlace, group: string, id: string) => `app-command:${page.installation ?? page.name}:${group}:${id}`

/**
 * The page's groups as the palette opens on them, in the page's order, each command with its key; the last group ends
 * with "‹App›'s keyboard shortcuts" (Renshi's sheet, `?`) when any has a key.
 */
export function pageGroups(page: AppPlace | undefined): RowGroup[] {
  if (!page) return []
  const groups = page.groups.map(
    (group, at): RowGroup => ({
      id: `page:${at}`,
      heading: group.title,
      rows: group.commands.map((command) =>
        commandRow({
          id: pageRowId(page, group.title, command.id),
          area: 'page',
          label: command.label,
          keywords: [page.name, group.title],
          keys: command.keys?.[0],
          icon: <NamedIcon name={command.icon} fallback={null} />,
          detail: `${page.name} · ${group.title.toLowerCase()}`,
          command: { type: 'app-command', place: page.place, id: command.id, group: group.title }
        })
      )
    })
  )
  const keyed = page.groups.some((g) => g.commands.some((c) => c.keys?.length))
  const last = groups.at(-1)
  if (!keyed || !last) return groups
  const sheet = commandRow({
    id: `app-shortcuts:${page.installation ?? page.name}`,
    area: 'page',
    label: `${page.name}’s keyboard shortcuts`,
    keywords: ['keys', 'help', 'shortcuts'],
    keys: '?',
    icon: <CommandIcon />,
    detail: page.name,
    command: { type: 'app-shortcuts', place: page.place }
  })
  return [...groups.slice(0, -1), { ...last, rows: [...last.rows, sheet] }]
}

/** The commands that have a key (SHORTCUT_COMMANDS), where they make sense now. */
function shortcutRows(state: PaletteState, labels: Partial<Record<keyof typeof SHORTCUTS, string>>): PaletteRow[] {
  return (Object.keys(SHORTCUT_COMMANDS) as (keyof typeof SHORTCUTS)[]).flatMap((id) => {
    const info = SHORTCUT_COMMANDS[id]
    if (!info || (info.when && !info.when(state))) return []
    const { label, keys, command } = SHORTCUTS[id]
    return commandRow({
      id: `cmd:${id}`,
      area: info.area,
      label: labels[id] ?? info.label ?? label,
      keywords: info.keywords,
      keys,
      icon: <info.icon />,
      command: info.command ?? command
    })
  })
}

/** The browser's commands with no key of their own, on the session on screen or the new session page. */
function browserRows({ browserShown, pageView }: RowSources, browserTools: boolean): PaletteRow[] {
  return [
    ...(browserTools || browserShown
      ? [
          commandRow({ id: 'cmd:reloadPage', area: 'browser', label: 'Reload page', keywords: ['browser', 'refresh'], icon: <RotateCwIcon />, command: { type: 'reload-page' } }),
          commandRow({
            id: 'cmd:findInPage',
            area: 'browser',
            label: browserShown ? 'Find' : 'Find in page',
            keywords: ['browser', 'search', 'text', 'page'],
            keys: browserShown ? SHORTCUTS.find.keys : undefined,
            icon: <SearchIcon />,
            command: { type: 'find-in-page' }
          })
        ]
      : []),
    ...(browserShown && pageView
      ? [
          commandRow({
            id: 'cmd:addSiteView',
            area: 'browser',
            label: 'Add page as a view',
            keywords: ['browser', 'site', 'save', 'shortcut', 'workspace', 'pin'],
            icon: <AddSiteViewIcon />,
            command: { type: 'add-site-view' }
          })
        ]
      : [])
  ]
}

/** The commands with no key of their own on the session on screen. */
function sessionRows(src: RowSources, browserTools: boolean): PaletteRow[] {
  const { active, openInApps, settings, draft } = src
  if (!active) return []
  const preferred = preferredOpenInApp(openInApps, settings.openInApp)
  const { unread } = sessionStatus(active)
  return [
    commandRow({ id: 'cmd:copyLastAnswer', area: 'chat', label: 'Copy last answer', keywords: ['clipboard', 'reply', 'response', 'markdown'], icon: <CopyIcon />, command: { type: 'copy-last-answer' } }),
    commandRow({ id: 'cmd:branchLastAnswer', area: 'chat', label: 'New chat from last answer', keywords: ['branch', 'fork', 'tab', 'conversation'], icon: <GitBranchIcon />, command: { type: 'branch-last-answer' } }),
    ...(draft
      ? [commandRow({ id: 'cmd:draftTestCases', area: 'chat', label: 'Draft test cases…', keywords: ['skill', 'artifact', 'given when then'], icon: <SparklesIcon />, command: { type: 'compose', text: draft } })]
      : []),
    ...closedChats(active).map((c) =>
      commandRow({ id: `reopen:${c.id}`, area: 'chat', label: `Reopen ${c.name}`, keywords: ['closed chat', 'tab', 'restore'], icon: <HistoryIcon />, command: { type: 'reopen-chat', chatId: c.id } })
    ),
    ...browserRows(src, browserTools),
    ...openInApps
      .filter((app) => app.id !== preferred?.id)
      .map((app) =>
        commandRow({ id: `openIn:${app.id}`, area: 'session', label: `Open in ${app.name}`, keywords: ['editor', 'terminal'], icon: <SquareArrowOutUpRightIcon />, command: { type: 'open-in', appId: app.id } })
      ),
    commandRow({ id: 'cmd:rename', area: 'session', label: 'Rename session', icon: <PencilIcon />, command: { type: 'session-action', action: 'rename', session: active } }),
    commandRow({
      id: 'cmd:unread',
      area: 'session',
      label: unread ? 'Mark as read' : 'Mark as unread',
      icon: unread ? <MailOpenIcon /> : <MailIcon />,
      command: { type: 'session-action', action: 'toggle-unread', session: active }
    }),
    commandRow({ id: 'cmd:reveal', area: 'session', label: 'Open folder', keywords: ['finder', 'reveal'], icon: <FolderOpenIcon />, command: { type: 'session-action', action: 'reveal', session: active } }),
    commandRow({ id: 'cmd:delete', area: 'session', label: 'Delete session…', icon: <Trash2Icon />, command: { type: 'session-action', action: 'delete', session: active } })
  ]
}

const appRows = ({ settings, feedback }: RowSources): PaletteRow[] => [
  commandRow({ id: 'cmd:notifications', area: 'app', label: 'Notifications', keywords: ['inbox', 'mentions', 'unread'], icon: <BellIcon />, command: { type: 'notifications' } }),
  commandRow({
    id: 'cmd:routines',
    area: 'app',
    label: 'Routines',
    keywords: ['schedule', 'cron', 'recurring', 'automation'],
    icon: <AlarmClockIcon />,
    command: { type: 'routines' }
  }),
  commandRow({
    id: 'cmd:newRoutine',
    area: 'app',
    label: 'New routine',
    keywords: ['schedule', 'cron', 'recurring', 'automation', 'create'],
    icon: <AlarmClockPlusIcon />,
    command: { type: 'new-routine' }
  }),
  commandRow({ id: 'cmd:marketplace', area: 'app', label: 'Marketplace', keywords: ['apps', 'install'], icon: <StoreIcon />, command: { type: 'settings', page: 'apps' } }),
  ...(settings.apps ?? []).map((a) =>
    commandRow({ id: `app:${a.id}`, area: 'app', label: a.name, keywords: ['app', 'open'], icon: <LayoutDashboardIcon />, command: { type: 'open-app', installation: a.id } })
  ),
  commandRow({ id: 'cmd:theme', area: 'app', label: 'Toggle light/dark theme', keywords: ['appearance', 'mode'], icon: <SunMoonIcon />, command: { type: 'toggle-theme' } }),
  commandRow({
    id: 'cmd:refreshAgents',
    area: 'app',
    label: 'Refresh agent status',
    keywords: ['claude', 'code', 'codex', 'copilot', 'deepseek', 'login', 'agent'],
    icon: <RefreshCwIcon />,
    command: { type: 'refresh-agents' }
  }),
  ...(feedback
    ? [commandRow({ id: 'cmd:feedback', area: 'app', label: 'Send feedback…', keywords: ['idea', 'help', 'contact', 'support'], icon: <MessageSquareIcon />, command: { type: 'send-feedback', entry: 'palette-feedback' } })]
    : [])
]

/** Every session but the one on screen, settled ones included, in the sidebar's order. */
function sessionListRows({ sessions, chip, projects, active }: RowSources): PaletteRow[] {
  const { list, working, settled } = sidebarSessions(sessions, [], { project: null, query: '' })
  const digits = sessionShortcuts(sessions, chip)
  return [...list, ...working, ...settled]
    .filter((s) => s.id !== active?.id)
    .map((s) => {
      const project = placeName(s.project, projects)
      return {
        id: `session:${s.id}`,
        kind: 'session',
        label: s.title,
        keywords: [project, ...s.chats.map((c) => providerName(c.provider)), s.worktree ? worktreeBranch(s.worktree) : 'project folder'],
        keys: digits.has(s.id) ? `mod+${digits.get(s.id)}` : undefined,
        waits: !s.settledAt && waitsOnUser(s),
        icon: <SessionStatusIcon meta={s} />,
        detail: project,
        project: s.project,
        named: true,
        command: { type: 'open-session', sessionId: s.id }
      }
    })
}

/** The other open chats of the session on screen. */
function chatRows(active: SessionMeta | null): PaletteRow[] {
  if (!active) return []
  const current = activeChat(active).id
  return openChats(active)
    .filter((c) => c.id !== current)
    .map((c) => ({
      id: `chat:${c.id}`,
      kind: 'chat',
      area: 'chat',
      label: c.name,
      icon: c.waiting || c.status === 'running' ? <ActivityIcon activity={c.waiting ? 'waiting' : 'working'} /> : <MessageSquareIcon />,
      detail: `Chat ${c.slot}`,
      command: { type: 'show-chat', chatId: c.id }
    }))
}

/** Settings' pages, then its single rows with their page; a row named as its page is the page's (its words are kept). */
function settingRows({ settings, projects }: RowSources): PaletteRow[] {
  const entries = allSettingRows(projects.map((p) => p.path), settings)
  const icons = new Map<string, ReactNode>(SETTINGS_PAGES.map((p) => [p.id, <p.icon key={p.id} />]))
  const isPage = (e: (typeof entries)[number]) => icons.has(e.page) && e.label === pageLabel(e.page)
  return [
    ...SETTINGS_PAGES.map(
      (p): PaletteRow => ({
        id: `page:${p.id}`,
        kind: 'setting',
        area: 'settings',
        label: p.label,
        keywords: ['settings', 'preferences', ...entries.filter((e) => e.page === p.id && isPage(e)).map((e) => e.keywords ?? '')],
        icon: icons.get(p.id),
        detail: 'Settings',
        named: true,
        command: { type: 'settings', page: p.id }
      })
    ),
    ...entries
      .filter((e) => !isPage(e))
      .map(
        (e): PaletteRow => ({
          id: `setting:${e.page}#${e.id}`,
          kind: 'setting',
          area: 'settings',
          label: e.label,
          keywords: e.keywords ? [e.keywords] : undefined,
          icon: icons.get(e.page) ?? <LayoutDashboardIcon />,
          detail: `Settings › ${rowPage(e)}`,
          named: true,
          command: { type: 'settings', page: e.page, target: e.id }
        })
      )
  ]
}

const artifactRows = (artifacts: AgentArtifact[]): PaletteRow[] =>
  artifacts.map((a) => ({
    id: `artifact:${a.id}`,
    kind: 'artifact',
    label: `Open artifact: ${a.title}`,
    keywords: [a.path, a.type],
    icon: a.type === 'folder' ? <FolderIcon /> : <FileTypeIcon file={a.path} />,
    detail: 'Artifact',
    command: { type: 'open-artifact', id: a.id }
  }))

const projectRows = (projects: Project[]): PaletteRow[] =>
  projects.map((p) => ({
    id: `project:${p.path}`,
    kind: 'project',
    label: `New session in ${p.name}`,
    keywords: p.github ? [p.github] : undefined,
    icon: <ProjectAvatar path={p.path} />,
    detail: 'Project',
    command: { type: 'new-session', project: p.path }
  }))

/** Everything the palette can find now; equal matches keep this order. */
export function paletteRows(src: RowSources): PaletteRow[] {
  const { active, settings } = src
  const chat = active && activeChat(active)
  const open = active ? openChats(active).length : 0
  // The new session page's chat too: its browsers act as a session's.
  const browsing = active ?? src.newPage
  const browserTools = !!browsing && hasAppTools(chatProfile(settings, activeChat(browsing)))
  const preferred = preferredOpenInApp(src.openInApps, settings.openInApp)
  const commands = shortcutRows(
    {
      session: !!active,
      draft: !!src.newPage,
      running: chat?.status === 'running',
      chats: open > 1,
      closable: !!chat && chatClosable(chat, open),
      browserTools,
      browserShown: src.browserShown,
      find: src.find,
      save: src.save,
      report: !!active && sessionHasReport(settings, active),
      layout: !!src.listToggle,
      feedback: src.feedback
    },
    {
      openIn: `Open in ${preferred?.name ?? FILE_MANAGER}`,
      toggleListLayout: LIST_TOGGLE_LABELS[src.listToggle ?? 'hide'],
      toggleBookmarksBar: settings.bookmarksBar ? 'Hide bookmarks bar' : 'Show bookmarks bar'
    }
  ).map((row) => (row.id === 'cmd:toggleListLayout' && src.listToggle === 'hide' ? { ...row, icon: <PanelLeftCloseIcon /> } : row))
  return [
    ...pageGroups(src.page).flatMap((g) => g.rows),
    ...openRows(src),
    ...unavailableViewRows(src),
    // Held back by the + menu until they hold something, yet found by name.
    ...(active ? WORKSPACE_TABS.filter((tab) => src.unoffered.includes(tab) && !src.absent.includes(tab)).map(tabRow) : []),
    ...commands,
    ...(active ? sessionRows(src, browserTools) : src.newPage ? browserRows(src, browserTools) : []),
    ...appRows(src),
    ...sessionListRows(src),
    ...chatRows(active),
    ...settingRows(src),
    ...artifactRows(src.artifacts),
    ...projectRows(src.projects)
  ]
}

export interface RowGroup {
  id: string
  heading: string
  rows: PaletteRow[]
  /** Shows each row's kind after its name: the group mixes them. */
  mixed?: true
  /** Muted lines after its rows: why its `disabled` ones are greyed (`groupFooter`). */
  footer?: string[]
}

/** A group's foot: why its rows of the new session page are greyed, said once (`launchFooter`); none without them. */
export const groupFooter = (rows: readonly PaletteRow[]): string[] | undefined => {
  const lines = launchFooter(rows)
  return lines.length ? lines : undefined
}

const RECENT_SHOWN = 2

const openGroup = (rows: PaletteRow[]): RowGroup => ({ id: 'open', heading: 'Open', rows, footer: groupFooter(rows) })

/**
 * The list before anything is typed: what was picked last, who waits, then what the focus, the chat and the session
 * offer, or where to start (on the new session page, after what opens there: `open`). An app's page on screen: its groups first when the keyboard was there (or it is the
 * screen), else after the chat's.
 */
export function openingGroups(
  rows: PaletteRow[],
  { open, recent, focus, active, page }: { open: PaletteRow[]; recent: readonly string[]; focus: PaletteFocus; active: SessionMeta | null; page?: RowGroup[] }
): RowGroup[] {
  const own = page ?? []
  const first = focus.area === 'app' || !active
  const byId = new Map(rows.map((r) => [r.id, r]))
  const pick = (...ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  // A pick that cannot open now (the new session page's greyed rows) is not offered again.
  const latest = pick(...recent).filter((r) => !r.disabled).slice(0, RECENT_SHOWN)
  const firstTime = !latest.length && !rows.some((r) => r.kind === 'session')
  const groups: RowGroup[] = [
    ...(first ? own : []),
    { id: 'recent', heading: 'Recent', rows: latest, mixed: true },
    { id: 'waiting', heading: 'Needs you', rows: rows.filter((r) => r.waits) },
    ...(active
      ? [
          ...(focus.area === 'browser' ? [{ id: 'tab', heading: 'This tab', rows: pick('cmd:takeScreenshot', 'cmd:commentElement', 'cmd:reloadPage', 'cmd:findInPage') }] : []),
          { id: 'chat', heading: `Chat ${activeChat(active).slot}`, rows: pick('cmd:newChat', 'cmd:stopAgent') },
          ...(first ? [] : own),
          openGroup(open)
        ]
      : [
          // The new session page: what opens on it, its other rows greyed.
          openGroup(open),
          { id: 'start', heading: 'Start', rows: pick('cmd:newSession', 'cmd:addProject', ...(firstTime ? ['page:shortcuts', 'cmd:settings'] : [])) }
        ])
  ]
  return groups.filter((g) => g.rows.length)
}

/** What can always be done with a text nothing matches: give it to the agent. Several projects: New session asks which, so none is named. */
export function messageRows(text: string, active: SessionMeta | null, projects: Project[]): PaletteRow[] {
  const project = projects.length === 1 ? projects[0] : undefined
  return [
    ...(active
      ? [commandRow({ id: 'text:write', area: 'chat', label: `Write in Chat ${activeChat(active).slot}`, icon: <MessageSquareIcon />, command: { type: 'compose', text, append: true } })]
      : []),
    commandRow({ id: 'text:session', area: 'app', label: 'New session', detail: project?.name ?? '', project: project?.path, named: true, icon: <PencilIcon />, command: { type: 'new-session-with', text } })
  ]
}
