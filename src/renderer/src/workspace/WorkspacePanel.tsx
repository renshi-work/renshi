import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { activeChat, chatsShareBrowsers, openChats } from '../../../shared/chats'
import { chatProfile, draftsTestCases, hasAppTools } from '../../../shared/profiles'
import { sessionArtifactsDir } from '../../../shared/core/session-files'
import type { Attachable } from '../../../shared/attachables'
import type { ArtifactRef } from '../../../features/agent-artifacts/shared'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import type { GitStatus } from '../../../features/changes/shared'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { useSentUploads } from '../../../features/uploads/renderer'
import { isCapture, isRecording } from '../../../features/captures/shared'
import { isDownload } from '../../../features/downloads/shared'
import { isTestBatch } from '../../../features/tests/shared'
import { artifactFiles, isUnread } from '../../../features/agent-artifacts/renderer'
import { Tabs, TabsContent } from '@renshi/design/components/tabs'
import type { SettingsPageId } from '@/settings/page-ids'
import { BrowserPanel, WorkspaceBrowserDialogs, WorkspaceBrowserError, useWorkspaceBrowsers } from '../../../features/browsers/renderer'
import { listLayout, setListTarget, STRIP_BELOW, toggleList, useListChoice } from '@/workspace/list-tab'
import { reportScreen } from '../../../features/dev-feedback/renderer'
import { useElementBelow } from '@/hooks/use-element-width'
import { useProjects } from '@/hooks/use-projects'
import { readSettings, useSettings } from '@/hooks/use-settings'
import { DRAFT_TEST_CASES_SKILL, canDraftTestCases, skillCommand } from '../../../features/skills/renderer'
import {
  readOpenSession,
  useAgentArtifacts,
  useArtifactComments,
  parseAttachedKey,
  useAttachedKey,
  useChatAttached,
  useChatPermissions,
  useOpenBrowsers,
  useOpenMeta,
  useSessionArtifacts,
  useSessionStarted,
  useWaitingChats
} from '@/store/sessions/hooks'
import { useWorkspaceKeys } from '@/workspace/workspace-keys'
import { isArtifactRef } from '@/lib/artifacts'
import { ChatTargetsContext, type ChatTargets } from '@/chat/chat-targets'
import { forwardToFind, setFindMemory, setFindScopeHidden } from '../../../features/find/renderer'
import { cn } from '@/lib/utils'
import { PaneContext } from '@/lib/pane-context'
import { report } from '@/lib/report'
import { artifactFileRequest, type WorkspaceRequest } from '@/lib/workspace'
import { sessionChannel } from '@/commands/session-channel'
import { tellRestored } from '../../../features/files/renderer'
import { openFileLink, sessionFiles, useUnsavedFiles } from '../../../features/project-files/renderer'
import { useShownAppPage } from '../../../features/apps/renderer'
import { CloseTerminalDialog, TerminalPanel, useSessionTerminals } from '../../../features/terminal/renderer'
import { revealTarget } from '@/workspace/reveal'
import { NO_SELECTION, type RevealItem, type TabSelection, type WorkspaceSession } from '@/workspace/tab-entry'
import { setOfferedViews } from '@/workspace/offered-views'
import { WORKSPACE_TAB_LIST, absentWorkspaceTabs, dynamicWorkspaceTabs, unofferedWorkspaceTabs, useDynamicWorkspaceTabs, workspaceTabEntry, type CoreTabContext } from '@/workspace/tabs'
import { OpenInBrowserContext } from '@/workspace/open-in-browser'
import {
  TERMINAL_PILL,
  browserPill,
  launchItems,
  launcherShows,
  launcherShowsNames,
  newAgentItems,
  pillTarget,
  readPills,
  recordingsRose,
  seenCountsPatch,
  tabPill,
  countedTabDot,
  useWorkspacePills,
  type CountedTab,
  type PillKey,
  type TabDot
} from '@/workspace/pills'
import type { WorkspaceLaunchItem } from '@/workspace/launch-item'
import { WorkspacePills } from '@/workspace/WorkspacePills'
import { WorkspaceLauncher } from '@/workspace/WorkspaceLauncher'
import { ApprovalElsewherePill } from '@/chat/ApprovalElsewherePill'
import { placeName } from '@/lib/sessions'
import {
  enterFullScreen,
  fullScreenDot,
  leaveFullScreen,
  markFullScreenNews,
  newsAfter,
  readFullScreen,
  updateFullScreen,
  useFullScreen,
  type FullScreenWatch
} from '@/workspace/full-screen'
import { DOTS, Dot } from '@/workspace/PillDot'
import { projectEnvironments } from '../../../shared/core/environments'

/**
 * The right side of a session, which its chats share (the branch and pull request are under each chat's message box):
 * what the session's pills show (`workspace/pills.ts`): a browser (the page takes the whole panel: the one exception
 * to the list-rail pattern), a fixed tab (Artifacts, Captures, Downloads, Uploads, Files, Changes, Notes, Context, plus
 * Test Cases and Test Results in Playwright projects), an app's view or the Terminal (the session's shells). It renders the pills into the session bar (`pillsSlot`) and, with none and the workspace hidden, the launcher into the
 * chat pane (`launcherSlot`); it stays mounted while the workspace is hidden. The browser shortcuts act on the browser
 * on screen.
 */
export function WorkspacePanel(props: Omit<WorkspacePanelProps, 'meta'>) {
  // The session on screen (store/sessions): its parts the workspace reads, never its transcripts (`useWorkspaceKeys`),
  // so a streamed item does not render it.
  const meta = useOpenMeta()
  return meta ? <OpenWorkspacePanel meta={meta} {...props} /> : null
}

type WorkspacePanelProps = Parameters<typeof OpenWorkspacePanel>[0]

function OpenWorkspacePanel({
  meta,
  status,
  onGitChanged,
  onRefreshStatus,
  onRefreshPr,
  pillsSlot,
  toggleSlot,
  launcherSlot,
  onCompose,
  onShowChat,
  onCaptured,
  onReviewWaiting,
  onNewChat,
  onSettings
}: {
  meta: SessionMeta
  /** The session folder's git status (polled by SessionView, which also shows it under the message box). */
  status: GitStatus | null | undefined
  /** Something changed on the branch: look again (status and pull request). */
  onGitChanged: () => void
  /** A call that may have written files ended: look at git's status again. */
  onRefreshStatus: () => void
  /** A turn ended: look at the pull request again (an agent may have opened one). */
  onRefreshPr: () => void
  /** Where the pills go: the session bar's workspace slot. */
  pillsSlot: HTMLElement | null
  /** Where the button hiding the workspace goes: the session bar's far right. */
  toggleSlot: HTMLElement | null
  /** Where the launcher goes while there are no pills: the chat pane. */
  launcherSlot: HTMLElement | null
  /** Puts text in the chat composer and focuses it. */
  onCompose: (text: string) => void
  /** Makes this chat the active one (a browser tab's "Show chat"). */
  onShowChat: (chatId: ChatId) => void
  /** A comment, screenshot or recording was attached to this chat's next message: it is shown, the caret in its composer. */
  onCaptured: (chatId: ChatId) => void
  /** Review on the approval row of the browser's full screen: leaves it for that chat's question. */
  onReviewWaiting: (chatId: ChatId) => void
  /** A capture (or an artifact comment's chip) made for a new chat: a chat tab opens with it attached. */
  onNewChat: (capture: Attachable) => void
  /** Opens a Settings page (a browser's "Identity settings…"). */
  onSettings: (page: SettingsPageId, target?: string) => void
}) {
  const artifacts = useSessionArtifacts()
  const agentArtifacts = useAgentArtifacts()
  const comments = useArtifactComments()
  const data: WorkspaceSession = useMemo(() => ({ meta, artifacts, agentArtifacts, comments }), [meta, artifacts, agentArtifacts, comments])
  const browserStates = useOpenBrowsers()
  const permissions = useChatPermissions()
  // The attachments and the Context tab are the active chat's; changes and files are the session's.
  const chat = activeChat(meta)
  // Captures and artifact comments go to the chat on screen unless the user picks another.
  const chatTargets = useMemo<ChatTargets>(
    () => ({ chats: openChats(meta), current: chat.id, show: onCaptured, newChat: onNewChat }),
    [meta, chat.id, onCaptured, onNewChat]
  )
  const settings = useSettings()
  // What the session has open (its pills), and whether the workspace shows.
  const [pills, dispatch] = useWorkspacePills(meta.id)
  const offScreen = pills.hidden
  const open = useCallback((key: PillKey) => dispatch({ type: 'open', key }), [dispatch])
  const target = pills.shown ? pillTarget(pills.shown) : null
  // The project's environments with a URL, the session's own first: the browsers' suggestions, bar and new-tab page.
  const projectSettings = settings.projects[meta.project]
  const environmentId = meta.environment?.id
  const environments = useMemo(() => {
    const list = projectEnvironments(projectSettings ?? {}).filter((e) => e.url?.trim())
    const own = list.filter((e) => e.id === environmentId)
    return [...own, ...list.filter((e) => e.id !== environmentId)].map((e) => ({ name: e.name, url: e.url!.trim() }))
  }, [projectSettings, environmentId])
  // The tabs features add after the fixed ones (the apps' views placed in this project's sessions or every session's, the
  // apps' pages open in this one).
  const extraTabs = useDynamicWorkspaceTabs(meta.id, meta.project)
  const shownExtra = (target?.kind === 'app' && extraTabs.find((t) => t.value === target.value)) || null
  // What each tab has selected (and opened inside a folder item), kept while another tab shows.
  const [selections, setSelections] = useState<Partial<Record<WorkspaceTab, TabSelection>>>({})
  const onSelectIn = useMemo(
    () =>
      Object.fromEntries(
        WORKSPACE_TAB_LIST.map(({ id }) => [id, (selected: string | null) => setSelections((s) => ({ ...s, [id]: { ...(s[id] ?? NO_SELECTION), selected } }))])
      ) as Record<WorkspaceTab, (id: string | null) => void>,
    []
  )
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null)
  const root = useRef<HTMLElement>(null)
  const projects = useProjects()
  const project = projects.find((p) => p.path === meta.project)
  const place = placeName(meta.project, projects)
  // Stable: an inline ref callback is detached and attached again each commit (one more render of the panel).
  const panelRef = useCallback((el: HTMLElement | null) => {
    root.current = el
    setPanelEl(el)
  }, [])
  /** The strip's button, the shortcut, the menu, the palette: this browser fills the window, or leaves it. */
  const toggleFullScreen = (id: BrowserId) =>
    readFullScreen() ? leaveFullScreen() : enterFullScreen({ sessionId: meta.id, browserId: id, chatId: chat.id })
  // The session's browsers (features/browsers): their pills, the one shown, their shortcuts.
  const stripSession = useMemo(() => ({ meta, browsers: browserStates, chats: permissions }), [meta, browserStates, permissions])
  const browsers = useWorkspaceBrowsers({
    data: stripSession,
    chatId: chat.id,
    // Every chat with a profile can drive a browser ("No profile" has none of the app's tools).
    drivers: openChats(meta).filter((c) => hasAppTools(chatProfile(settings, c))),
    projectName: place,
    environments,
    shownId: target?.kind === 'browser' ? target.id : null,
    onShow: (id) => open(browserPill(id)),
    onShowChat,
    onSettings,
    onFullScreen: toggleFullScreen
  })
  const shownBrowser = browsers.shown
  // The browser's full screen (`full-screen.ts`): whatever needs another part of the app (another pill or none, another
  // chat; another session or screen unmounts this) ends it first.
  const fullScreen = useFullScreen(meta.id)
  const fullScreenBrowser = !pills.hidden && shownBrowser ? shownBrowser.id : null
  useEffect(() => {
    updateFullScreen({ sessionId: meta.id, shownBrowser: fullScreenBrowser, chatId: chat.id })
  }, [meta.id, fullScreenBrowser, chat.id, fullScreen])
  useEffect(() => () => leaveFullScreen(), [])
  const shownTab = target?.kind === 'tab' ? target.tab : null
  /** Shows a fixed tab: its pill, the workspace with it. */
  const showTab = useCallback((next: WorkspaceTab) => open(tabPill(next)), [open])
  /** Counts the requests to move, hide or show the list (shortcut, View menu, palette). */
  const [toggleRequest, setToggleRequest] = useState(0)
  const [commitFocus, setCommitFocus] = useState(0)
  const [terminalFocus, setTerminalFocus] = useState(0)
  // The session's shells (an exited one counts until closed), all in the Terminal pill.
  const terminals = useSessionTerminals(meta.id)
  const shells = terminals.list.length
  // The project's run command (Run).
  const runScript = settings.projects[meta.project]?.runScript?.trim() || undefined
  const terminalOnScreen = !pills.hidden && pills.shown === TERMINAL_PILL
  // What runs in the shells (besides the shells themselves): the pill's dot, and × asks first.
  const running = [...new Set(terminals.list.flatMap((t) => (t.running ? [t.running] : [])))]
  /** × on the Terminal pill: closes every shell (asked first while something runs), and the pill with the last. */
  const closeTerminal = () => {
    if (!shells) return dispatch({ type: 'close', key: TERMINAL_PILL })
    terminals.requestClose(
      terminals.list.map((t) => t.id),
      'Close the terminal?'
    )
  }
  const narrow = useElementBelow(root, STRIP_BELOW)

  useEffect(() => {
    // For the notes of the dev feedback widget (dropped from production builds).
    if (import.meta.env.DEV) reportScreen({ workspaceTab: pills.hidden ? undefined : (pills.shown ?? undefined) })
  }, [pills.shown, pills.hidden])

  // Shells found when the session is shown (one left from before) give the Terminal its pill, not shown; the last
  // one closed closes it. On the first list, "no shell" also closes a pill left from before (its shells gone meanwhile).
  const hadShells = useRef(false)
  const listed = useRef(false)
  useEffect(() => {
    if (!terminals.loaded) return
    if (!listed.current) dispatch({ type: 'terminal', open: shells > 0 })
    else if (!shells && hadShells.current) dispatch({ type: 'terminal', open: false })
    hadShells.current = shells > 0
    listed.current = true
  }, [dispatch, shells, terminals.loaded])
  /** Starts a shell (Run's with its command) and shows it. */
  const startShell = (command?: string) => {
    const created = terminals.create(command)
    created.then(
      () => setTerminalFocus((n) => n + 1),
      // No shell after all: the pill opened for it closes.
      () => !shells && dispatch({ type: 'terminal', open: false })
    )
    report(created, 'Could not start a terminal')
  }
  /** ⌘J off screen, Run, Terminal in the launcher or the + menu: the Terminal pill, shown, with a shell. */
  const openTerminal = (command?: string) => {
    open(TERMINAL_PILL)
    if (command || !shells) return startShell(command)
    setTerminalFocus((n) => n + 1)
  }
  /** ⌘J: shows the Terminal, or with it on screen the pill shown before (none: hides the workspace). */
  const toggleTerminal = () => (terminalOnScreen ? dispatch({ type: 'back' }) : openTerminal())

  // Out of sight, nothing here takes the find commands; leaving a tab (or the panel) closes a document's find row.
  useEffect(() => {
    setFindScopeHidden('workspace', offScreen)
    return () => setFindScopeHidden('workspace', false)
  }, [offScreen])

  // The Uploads tab's list, for its layout.
  const uploads = useSentUploads(artifacts)
  // The counted tabs (a dot on their pill when they got something while not on screen) and what runs there.
  const counted: Record<CountedTab, number> = {
    captures: artifacts.filter(isCapture).length,
    downloads: artifacts.filter(isDownload).length,
    uploads: uploads.length,
    batches: artifacts.filter(isTestBatch).length
  }
  const working: Record<CountedTab, boolean> = {
    captures: false,
    downloads: artifacts.some((a) => isDownload(a) && a.state === 'progressing'),
    uploads: false,
    batches: artifacts.some((a) => isTestBatch(a) && a.status === 'running')
  }
  // A recording saved (Stop, or a message sent while recording) puts the Captures pill in the bar, not shown: its new dot
  // says where it went. The first count seen of a session is not new.
  const recordings = artifacts.filter(isRecording).length
  const recordingsSeen = useRef(new Map<string, number>())
  useEffect(() => {
    if (recordingsRose(recordingsSeen.current, meta.id, recordings)) dispatch({ type: 'add', key: tabPill('captures') })
  }, [dispatch, meta.id, recordings])
  const countsKey = JSON.stringify(counted)
  // What the user saw: the counts on the first look, the shown tab's while on screen.
  useEffect(() => {
    const patch = seenCountsPatch(readPills(meta.id), JSON.parse(countsKey) as Record<CountedTab, number>)
    if (patch) dispatch({ type: 'seenCounts', counts: patch })
  }, [countsKey, dispatch, meta.id, pills.shown, pills.hidden])
  // The tabs this session does not have (each tab's `available`), and what the launcher and the + menu leave out:
  // those and the tabs holding nothing yet (each tab's `offered`). Each the same array while it stays the same.
  const git = status === undefined ? undefined : status !== null
  const absentKey = absentWorkspaceTabs({ data, project }).join(' ')
  const unofferedKey = unofferedWorkspaceTabs({ data, project, git }).join(' ')
  const absent = useMemo(() => (absentKey ? (absentKey.split(' ') as WorkspaceTab[]) : []), [absentKey])
  const unoffered = useMemo(() => (unofferedKey ? (unofferedKey.split(' ') as WorkspaceTab[]) : []), [unofferedKey])
  // The palette lists the same views as the + menu.
  useEffect(() => {
    setOfferedViews({ sessionId: meta.id, absent, unoffered })
    return () => setOfferedViews(null)
  }, [meta.id, absent, unoffered])
  // The pills of tabs the session does not have (any more) and of views no longer placed close. The features' tabs are
  // read as the effect runs: one opened since that render already has its pill, which must stay.
  const viewsKey = extraTabs.map((t) => t.value).join(' ')
  useEffect(() => {
    const now = dynamicWorkspaceTabs({ id: meta.id, project: meta.project, settings: readSettings() })
    dispatch({ type: 'pruneAbsent', absent, appViews: now.map((t) => t.value) })
  }, [dispatch, absent, viewsKey, meta.id, meta.project])
  // A feature's tab on screen hears of it (its dot goes), and the agent may ask which app's page that is ("this one").
  const extraOnScreen = !pills.hidden && target?.kind === 'app' ? target.value : null
  useEffect(() => {
    if (!extraOnScreen) return
    const now = dynamicWorkspaceTabs({ id: meta.id, project: meta.project, settings: readSettings() })
    now.find((t) => t.value === extraOnScreen)?.onShown?.()
  }, [extraOnScreen, meta.id, meta.project])
  useShownAppPage(meta.id, extraOnScreen)
  // The session's browsers have their pills (new ones at the end, in identity order); what an agent opens shows, and
  // the workspace with it unless the user hid it in this session (`newAgentItems`).
  const browserIds = browsers.list.map((b) => b.id).join(' ')
  useEffect(() => {
    dispatch({ type: 'syncBrowsers', ids: browserIds ? browserIds.split(' ') : [] })
  }, [dispatch, browserIds])
  const sessionBrowsers = meta.browsers
  const artifactCount = agentArtifacts.length
  useEffect(() => {
    const before = readPills(meta.id).seen
    const { open: opened, seen } = newAgentItems(before, sessionBrowsers ?? [], artifactCount)
    // In the browser's full screen it gets its pill but does not take the screen.
    if (seen !== before) dispatch({ type: 'agentOpened', keys: opened, seen, hold: !!readFullScreen() })
  }, [dispatch, meta.id, sessionBrowsers, artifactCount])
  // Edits a crash or a reload left unsaved are back: their tab gets its pill, not shown.
  useEffect(() => {
    void tellRestored(sessionFiles(meta.id), {
      add: () => dispatch({ type: 'add', key: tabPill('files') }),
      show: (path) => sessionChannel.post(meta.id, { kind: 'open-file', path })
    })
    void tellRestored(artifactFiles(meta.id), {
      add: () => dispatch({ type: 'add', key: tabPill('artifacts') }),
      show: (id) => sessionChannel.post(meta.id, artifactFileRequest(id))
    })
  }, [dispatch, meta.id])
  // Where the list of Artifacts and Uploads sits (one choice for both): a lone item has none, under 500 px it is the strip.
  const savedList = useListChoice()
  const layout = listLayout({ saved: savedList, narrow, items: agentArtifacts.map((a) => ({ folder: a.type === 'folder' })) })
  const uploadsLayout = listLayout({ saved: savedList, narrow, items: uploads.map((u) => ({ folder: u.source === 'folder' && !!u.file })) })
  const onUploads = shownTab === 'uploads' && !shownBrowser
  // Files on screen, wide enough for its list beside the file.
  const onFiles = shownTab === 'files' && !shownBrowser && !offScreen && !narrow
  // The shortcut, the View menu and the palette act on the list of Files or Uploads when it shows, else of Artifacts.
  const listTarget = onFiles ? 'files' : (onUploads ? uploadsLayout.toggle : layout.toggle) ? 'items' : null
  useEffect(() => {
    setListTarget(listTarget)
    return () => setListTarget(null)
  }, [listTarget])
  // The shortcut or the palette asked: with neither Files nor Uploads on screen Artifacts shows first
  // (`toggleLayout`); its list changes once that tab is on screen and says whether it can.
  const toggleLayout = () => {
    if (!onUploads && !onFiles) showTab('artifacts')
    setToggleRequest((n) => n + 1)
  }
  const toggled = useRef(toggleRequest)
  useEffect(() => {
    if (toggleRequest === toggled.current) return
    toggled.current = toggleRequest
    toggleList()
  }, [toggleRequest])
  /** Shows a tab with an item selected in it, as its entry's `select` says. */
  const reveal = (next: WorkspaceTab, item?: RevealItem) => {
    const selection = item && workspaceTabEntry(next).select?.(item)
    if (selection) setSelections((s) => ({ ...s, [next]: { ...(s[next] ?? NO_SELECTION), ...selection } }))
    showTab(next)
  }
  // The workspace's session requests (commands/session-channel.ts): the menu's commands as they always ran, the
  // palette's requests, the Commit… under the message box, the chat pane's links and attachments. Each opens its pill.
  const runRequest = (request: WorkspaceRequest) => {
    if (browsers.run(request)) return
    switch (request.kind) {
      case 'command': {
        const { command } = request
        // A tab's shortcut opens its pill, and the workspace with it.
        if (command.type === 'show-workspace-tab') return showTab(command.tab)
        if (command.type === 'toggle-terminal') return toggleTerminal()
        if (command.type === 'run') return runScript && openTerminal(runScript)
        if (command.type === 'toggle-list-layout') {
          // ⌥⌘L in a find field is Find in selection.
          if (forwardToFind('in-selection')) return
          return toggleLayout()
        }
        return
      }
      case 'show-tab':
        return showTab(request.tab)
      case 'open-terminal':
        return openTerminal()
      case 'open-view':
        return open(request.value as PillKey)
      case 'toggle-list-layout':
        return toggleLayout()
      case 'commit':
        showTab('changes')
        return setCommitFocus((n) => n + 1)
      case 'open-artifact':
        return reveal('artifacts', { id: request.id })
      case 'open-file':
        return reveal('files', { id: request.path })
      // A chat attachment was clicked, or the agent checks an app: that item in its tab.
      case 'reveal': {
        const open = readOpenSession()
        const target = open && revealTarget(request, open)
        if (target) reveal(target.tab, target.item)
        return
      }
    }
  }
  // Requests arrive through the long-lived subscription below; route them to this render's handler so they see current state.
  const workspaceRequest = useRef(runRequest)
  useEffect(() => {
    workspaceRequest.current = runRequest
  })
  useEffect(() => sessionChannel.subscribe(meta.id, 'workspace', (request) => workspaceRequest.current(request)), [meta.id])

  const attached = useChatAttached(chat.id)
  // What every chat's next message holds: a browser's row after Stop shows while its recording waits in one.
  const attachedKey = useAttachedKey()
  const chatsAttached = useMemo(() => parseAttachedKey(attachedKey), [attachedKey])
  // In full screen, the exit button tells what the hidden chat would: a chat waiting on the user, the agent at work,
  // something new since entering (`newsAfter`: the agent stopped, an attachment, a pill).
  const waitingChats = useWaitingChats()
  const watch: FullScreenWatch = { running: chat.status === 'running', attached: attached.length, pills: pills.order.length }
  const watched = useRef(watch)
  useEffect(() => {
    if (fullScreen && newsAfter(watched.current, watch)) markFullScreenNews()
    watched.current = watch
  })
  const exitDot = fullScreen && fullScreenDot({ waiting: waitingChats.length > 0, working: watch.running, news: fullScreen.news })
  // From every open chat's transcript (their agents share the worktree): the attachments sent, and
  // the git keys: a finished call that may write changes the status; a turn's end may have opened a pull request.
  const { sent: sentKey, status: statusKey, pr: prKey } = useWorkspaceKeys()
  const seenKeys = useRef({ status: statusKey, pr: prKey })
  useEffect(() => {
    if (statusKey !== seenKeys.current.status) onRefreshStatus()
    if (prKey !== seenKeys.current.pr) onRefreshPr()
    seenKeys.current = { status: statusKey, pr: prKey }
  }, [statusKey, prKey, onRefreshStatus, onRefreshPr])

  const sent = useMemo(() => new Set(sentKey ? sentKey.split('\n') : []), [sentKey])
  const attachedRefs = useMemo(
    () => attached.map((id) => artifacts.find((a) => a.id === id)).filter((a): a is ArtifactRef => !!a && isArtifactRef(a)),
    [attached, artifacts]
  )
  // The empty Artifacts tab offers test cases to a testing chat only.
  const draftCommand =
    canDraftTestCases(settings, meta.project) && draftsTestCases(chatProfile(settings, chat)) ? skillCommand(chat.provider, DRAFT_TEST_CASES_SKILL) : null

  // What every tab's content gets (workspace/tab-entry.ts, workspace/core-tabs.tsx).
  const ctx: CoreTabContext = {
    data,
    chat,
    attached,
    sent,
    showTab,
    reveal,
    project,
    status,
    onGitChanged,
    commitFocus,
    onCompose,
    draftCommand,
    agentArtifacts,
    artifactsDir: `${meta.cwd}/${sessionArtifactsDir(meta)}`,
    attachedRefs,
    artifactsShape: layout.shape,
    uploadsShape: uploadsLayout.shape,
    openFileLink: (link) => void openFileLink({ ...link, sessionId: meta.id, cwd: meta.cwd, show: (path) => reveal('files', { id: path }) }),
    narrow
  }
  // The pill shown is the Tabs value: a browser's (`browser:<id>`), a tab's (`tab:<id>`), a feature's (`app:…`) or `terminal`.
  const tabsValue = pills.shown ?? ''
  useEffect(() => {
    setFindMemory({ open: false })
  }, [tabsValue, offScreen])

  // The launcher (no pills) and the + menu: the same list, the + menu with Run when the project has a run command.
  const items = launchItems({ unoffered, appViews: extraTabs })
  const launch = (item: WorkspaceLaunchItem) => {
    switch (item.kind) {
      case 'new-browser':
        return
      case 'tab':
      case 'app':
        return open(item.key)
      case 'terminal':
        return openTerminal()
      case 'run':
        return runScript && openTerminal(runScript)
    }
  }
  const closeTab = async (tab: WorkspaceTab) => {
    const entry = workspaceTabEntry(tab)
    if (entry.mayClose && !(await entry.mayClose(meta.id))) return
    dispatch({ type: 'close', key: tabPill(tab) })
  }
  const changed = status?.files.length ?? 0
  const unsavedFiles = useUnsavedFiles(meta.id)
  /** A tab pill's dot: something runs there, it got something while not on screen, or holds unsaved edits. */
  const tabDot = (t: WorkspaceTab): TabDot => {
    if (t === 'files') return unsavedFiles ? 'unsaved' : null
    if (t === 'artifacts') return agentArtifacts.some((a) => a.writing) ? 'working' : agentArtifacts.some(isUnread) ? 'new' : null
    if (!(t in counted)) return null
    return countedTabDot({
      working: working[t as CountedTab],
      count: counted[t as CountedTab],
      seen: pills.seenCounts[t],
      onScreen: !pills.hidden && pills.shown === tabPill(t)
    })
  }
  const beforeFirstMessage = !useSessionStarted()

  return (
    <OpenInBrowserContext.Provider value={browsers.openInBrowser}>
    <ChatTargetsContext.Provider value={chatTargets}>
    <PaneContext.Provider value={offScreen ? null : panelEl}>
    {pillsSlot &&
      createPortal(
        <WorkspacePills
          pills={pills}
          dispatch={dispatch}
          browsers={browsers}
          chatBadges={chatsShareBrowsers(meta)}
          views={extraTabs}
          items={launchItems({ unoffered, appViews: extraTabs, withRun: !!runScript })}
          runScript={runScript}
          changes={changed}
          tabDot={tabDot}
          onLaunch={launch}
          onCloseTab={(tab) => report(closeTab(tab), 'Could not close the tab')}
          terminal={{ running, onClose: closeTerminal }}
          toggleSlot={toggleSlot}
        />,
        pillsSlot
      )}
    {launcherSlot &&
      launcherShows(pills) &&
      createPortal(
        <WorkspaceLauncher
          items={items}
          names={launcherShowsNames(pills, beforeFirstMessage)}
          onNames={(names) => dispatch({ type: 'setLauncherNames', names })}
          browsers={browsers}
          onLaunch={launch}
        />,
        launcherSlot
      )}
    <section ref={panelRef} data-workspace="" className="relative flex min-w-0 flex-1 flex-col">
      <Tabs value={tabsValue} className="min-h-0 flex-1 gap-0">
        <WorkspaceBrowserError browsers={browsers} />
        <WorkspaceBrowserDialogs browsers={browsers} container={offScreen ? null : panelEl} />
        <CloseTerminalDialog terminals={terminals} container={offScreen ? null : panelEl} />
        {browsers.panel && (
          <TabsContent value={browsers.tabValue!} className="flex min-h-0">
            <BrowserPanel
              key={browsers.panel.browserId}
              {...browsers.panel}
              chatsAttached={chatsAttached}
              onViewCapture={(id) => reveal('captures', { id })}
              fullScreen={!!fullScreen}
              fullScreenDot={exitDot ? <Dot dot={exitDot} className="absolute top-1 right-1" /> : undefined}
              fullScreenDotLabel={exitDot ? DOTS[exitDot].label : undefined}
              banner={
                fullScreen ? (
                  <ApprovalElsewherePill
                    waiting={waitingChats}
                    project={place}
                    onReview={onReviewWaiting}
                    className="border-t-0"
                  />
                ) : undefined
              }
              onToggleFullScreen={() => toggleFullScreen(browsers.panel!.browserId)}
            />
          </TabsContent>
        )}
        {WORKSPACE_TAB_LIST.filter((entry) => !absent.includes(entry.id)).map(({ id, column, Panel }) => (
          <TabsContent key={id} value={tabPill(id)} className={cn('flex min-h-0', column && 'flex-col')}>
            <ErrorBoundary title="This tab ran into a problem" resetKey={ctx.data.meta.id}>
              <Panel ctx={ctx} selection={selections[id] ?? NO_SELECTION} onSelect={onSelectIn[id]} />
            </ErrorBoundary>
          </TabsContent>
        ))}
        {shownExtra && (
          <TabsContent value={shownExtra.value} className="flex min-h-0 flex-col">
            {shownExtra.panel()}
          </TabsContent>
        )}
        {shells > 0 && (
          <TabsContent value={TERMINAL_PILL} className="flex min-h-0 flex-col">
            <TerminalPanel
              terminals={terminals}
              onCreate={startShell}
              onShow={() => setTerminalFocus((n) => n + 1)}
              runScript={runScript}
              focusKey={terminalFocus}
            />
          </TabsContent>
        )}
      </Tabs>
    </section>
    </PaneContext.Provider>
    </ChatTargetsContext.Provider>
    </OpenInBrowserContext.Provider>
  )
}
