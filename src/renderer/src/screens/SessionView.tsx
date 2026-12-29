import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircleIcon, PlusIcon } from 'lucide-react'
import type { GroupImperativeHandle, Layout } from 'react-resizable-panels'
import { appKey } from '../../../features/apps/shared'
import { noteAppSession, PreviewLinkChip, useAppLinks, viewHistory } from '../../../features/apps/renderer'
import { activeChat, chatBarLayout, chatClosable, chatEmpty, chatsShareBrowsers, closedChats, folderPeers, MAX_OPEN_CHATS, neighbourChat, openChats, sessionRunning } from '../../../shared/chats'
import { findEnvironment, projectEnvironments } from '../../../shared/core/environments'
import { lastProjectProfile } from '../../../shared/profiles'
import type { Attachable } from '../../../shared/attachables'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta, SessionMeta, SessionPlaceChange } from '../../../shared/core/sessions'
import { isNoProject } from '../../../shared/core/no-project'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
import { ApprovalElsewherePill } from '@/chat/ApprovalElsewherePill'
import { placeName, recentProjects } from '@/lib/sessions'
import { Chat } from '@/chat/Chat'
import { PlaceLine, type PlacePicking } from '@/chat/composer/PlaceLine'
import { useTracingState } from '../../../features/tracing/renderer'
import { isTraced } from '../../../features/tracing/shared'
import { sessionBrowsers, browsersClient } from '../../../features/browsers/renderer'
import { ChatTabs } from '@/chat/ChatTabs'
import { ClosedChatsMenu } from '@/chat/ClosedChatsMenu'
import { SessionBar } from '@/screens/SessionBar'
import { WorkspacePanel } from '@/workspace/WorkspacePanel'
import { launcherGap, tabPill, useWorkspacePills } from '@/workspace/pills'
import { followNextChat, leaveFullScreen, readFullScreen, useFullScreen } from '@/workspace/full-screen'
import { useElementBelow } from '@/hooks/use-element-width'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useProjects } from '@/hooks/use-projects'
import { agentCatalogs, useProviders } from '../../../features/agents/renderer'
import { useSettings } from '@/hooks/use-settings'
import { BranchStatus, sessionBranch, useBranchWork, useWorkspaceStatus } from '../../../features/changes/renderer'
import { ChatColorsContext, drafts } from '@/chat/chats'
import { forwardToFind } from '../../../features/find/renderer'
import { errorMessage } from '@/lib/errors'
import { noAgentReady, startingModel } from '../../../features/agents/shared'
import { projectPage, type SettingsPageId } from '@/settings/page-ids'
import { PaneContext } from '@/lib/pane-context'
import { cn } from '@/lib/utils'
import type { ChatCommand, ChatPaneRequest, DictateCommand, TurnCommand } from '@/lib/workspace'
import { sessionChannel } from '@/commands/session-channel'
import { readOpenSession, useChatLoaded, useOpenBrowsers, useOpenMeta, useSessionList, useSessionMovable, useSessionStarted, useWaitingElsewhere } from '@/store/sessions/hooks'
import { chatsClient } from '@/lib/clients'
import { agentArtifactsClient } from '../../../features/agent-artifacts/renderer'
import { creationFailed, unsent, useUnsentError } from '@/sessions/unsent'
import { useDraftPlace } from '@/sessions/use-draft-place'
import { report, showError } from '@/lib/report'
import { lastAnswer } from '@/chat/transcript/transcript'
import { copyText } from '@/chat/transcript/MessageActions'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import { AppLinksContext } from '@/lib/app-links'
import { ArtifactRevealContext } from '@/lib/artifact-reveal'

/**
 * The chat / workspace split, saved in localStorage and shared by every session. Whether the workspace shows is each
 * session's (`workspace/pills.ts`).
 */
const DEFAULT_SPLIT: Layout = { chat: 38, workspace: 62 }
const COLLAPSED_LAYOUT: Layout = { chat: 100, workspace: 0 }
/** How long collapsing or restoring the workspace takes to move the handle (none under reduced motion, see the panel classes). */
const SWITCH_MS = 180
/**
 * Below this pane width the inactive chat pills keep only their badge and status; also below `CHAT_PILL_WIDTH` a chat,
 * where shrunk names would be cut to a letter or two.
 */
const COMPACT_WIDTH = 420
const CHAT_PILL_WIDTH = 140
/** Below this pane width (the transcript's 768 px and twice 48 px) the launcher's rail takes 48 px of the transcript. */
const RAIL_GAP_WIDTH = 864
/** Below this one (768 px and twice 192 px) the launcher's list takes 192 px of it. */
const LIST_GAP_WIDTH = 1152

function readSplit(): Layout {
  return readPref(
    PREFS.sessionSplit,
    (raw) => {
      const parsed: unknown = JSON.parse(raw ?? 'null')
      if (!parsed || typeof parsed !== 'object') return undefined
      const { chat, workspace } = parsed as Record<string, unknown>
      return typeof chat === 'number' && typeof workspace === 'number' && chat > 0 && workspace > 0 ? { chat, workspace } : undefined
    },
    DEFAULT_SPLIT
  )
}

/**
 * A session: the session bar across the top (the chats as pills over the chat pane, the workspace's pills over the
 * workspace, Open in at the end), then on the left the active chat's conversation, with its place and where its branch
 * stands under each message box (and the workspace's launcher while nothing is open); on the right the workspace the
 * session's chats share, shown while something in it is (its pills say what). Every open
 * chat's conversation stays mounted (hidden when it is not the active one), so drafts and scroll positions survive
 * switching. New chat opens a chat at once (the session's empty one if it has one); closing one asks nothing, since
 * it comes back from Closed chats.
 *
 * A draft (`SessionMeta.draft`, the new session page) is the same tree without what needs a session: New chat, Open in,
 * the branch's state; its workspace opens only the views, browsers and Files (`WorkspacePanel`). Its first message makes
 * it a session in place: nothing remounts, what is open stays.
 */
export function SessionView(props: SessionViewProps) {
  // The session on screen (store/sessions); App only mounts this view once it is loaded. Its meta only: the chats read
  // their own state (`useChat`), so a streamed item re-renders the chat it is in, not this view.
  const meta = useOpenMeta()
  return meta ? <OpenSessionView meta={meta} {...props} /> : null
}

/** Above a draft's message box: its session could not be created, and why (Send tries again). No `project`: No project, which has no settings. */
function CreationError({ id, project, onSettings }: { id: string; project?: string; onSettings: () => void }) {
  const error = useUnsentError(id)
  if (!error) return null
  return (
    <div className="relative">
      <Alert variant="destructive" className={cn(project && 'pr-36')}>
        <AlertCircleIcon />
        <AlertTitle>{creationFailed(project)}</AlertTitle>
        <AlertDescription className="wrap-anywhere">{error}</AlertDescription>
      </Alert>
      {project && (
        <Button variant="outline" size="sm" className="absolute top-2 right-2" onClick={onSettings}>
          Project settings
        </Button>
      )}
    </div>
  )
}

interface SessionViewProps {
  /** Leaves the session for a Settings page ("Add agent…", "Edit defaults", "Manage profiles…"). */
  onSettings: (page: SettingsPageId, target?: string) => void
  /** Another environment or folder while nothing was sent in the session (`sessionMovable`); resolves once done or refused. */
  onReconfigure: (change: SessionPlaceChange) => Promise<void>
  /** A draft's other project; `beforeMove` runs when its message goes there. True once it moved. */
  onMoveDraft: (project: Project, beforeMove: () => void) => Promise<boolean>
}

function OpenSessionView({ meta, onSettings, onReconfigure, onMoveDraft }: SessionViewProps & { meta: SessionMeta }) {
  // Every session: a new chat starts with the profile last used in the project.
  const sessions = useSessionList()
  const chats = openChats(meta)
  const chat = activeChat(meta)
  const settings = useSettings()
  const tracingState = useTracingState()
  const projects = useProjects()
  const project = projects.find((p) => p.path === meta.project)
  const liveBrowsers = useOpenBrowsers()
  const browsers = sessionBrowsers({ meta, browsers: liveBrowsers }, settings)
  // The environment's current name; the snapshot when it was deleted since.
  const environment = meta.environment
    ? (findEnvironment(settings.projects[meta.project], meta.environment.id)?.name ?? meta.environment.name)
    : undefined
  const pane = useRef<HTMLDivElement | null>(null)
  // The chat pane and the bar's workspace slot, as elements: the workspace renders its launcher and pills into them.
  const [paneEl, setPaneEl] = useState<HTMLDivElement | null>(null)
  const paneRef = useCallback((el: HTMLDivElement | null) => {
    pane.current = el
    setPaneEl(el)
  }, [])
  const [pillsSlot, setPillsSlot] = useState<HTMLDivElement | null>(null)
  const [toggleSlot, setToggleSlot] = useState<HTMLDivElement | null>(null)
  const compact = useElementBelow(pane, Math.max(COMPACT_WIDTH, chats.length * CHAT_PILL_WIDTH))
  const railNarrow = useElementBelow(pane, RAIL_GAP_WIDTH)
  const listNarrow = useElementBelow(pane, LIST_GAP_WIDTH)
  const [pills, dispatchPills] = useWorkspacePills(meta.id)
  const fullScreen = useFullScreen(meta.id) !== null
  const hidden = pills.hidden
  const providers = useProviders()
  const closed = closedChats(meta)
  const bar = chatBarLayout(chats, closed)
  const full = bar.full
  // What New chat says when it cannot open a chat (the limit, an error); shown in a popover on it.
  const [addNotice, setAddNotice] = useState<string | null>(null)
  // The branch and its pull request: shown under each chat's message box, used by the workspace's Changes tab.
  const { status, pr, refresh, refreshPr } = useWorkspaceStatus(meta.draft ? null : meta.id)
  const branch = sessionBranch(meta, status)
  // What the session's tabs of apps with `"session": true` read (`useSession()`): moved on as the poll above sees changes.
  const environmentId = meta.environment?.id
  const draft = !!meta.draft
  useEffect(
    () => noteAppSession({ id: meta.id, title: meta.title, project: meta.project, cwd: meta.cwd, environment: environmentId, draft }, branch, status),
    [meta.id, meta.title, meta.project, meta.cwd, environmentId, draft, branch, status]
  )
  // The new session page's views not in the project it moves to are asked about first; a separate copy closes Files.
  const draftPlace = useDraftPlace(meta, browsers.map((b) => b.name), onMoveDraft)
  // While nothing was sent in the session (`sessionMovable`), its environment and branch can still change: the line under the message box offers them.
  const movable = useSessionMovable()
  // The launcher in a pane too narrow for both: the transcript leaves it its room (48 px for the rail, 192 for the list).
  const started = useSessionStarted()
  const gap = launcherGap(pills, !started, { rail: railNarrow, list: listNarrow })
  // No project has no environment or branch to pick.
  const place = movable && !isNoProject(meta.project)
    ? {
        environments: projectEnvironments(settings.projects[meta.project]),
        git: meta.draft?.git ?? !!project?.git,
        onChange: (change: SessionPlaceChange) => {
          unsent.clearError(meta.id)
          return onReconfigure(change)
        },
        onEditEnvironments: () => onSettings(projectPage(meta.project), 'project-environments'),
        project:
          meta.draft && project && projects.length > 1
            ? {
                projects: [project, ...recentProjects(sessions, projects).flatMap((path) => projects.filter((p) => p.path === path && p !== project))],
                onChange: draftPlace.move
              }
            : undefined
      }
    : undefined
  const gitChanged = useCallback(() => {
    void refresh()
    void refreshPr()
  }, [refresh, refreshPr])
  const refreshStatus = useCallback(() => void refresh(), [refresh])
  // A branch action under way stays with the session: switching chats in the middle of a Push keeps the spinner.
  const branchWork = useBranchWork(meta.id, gitChanged)
  const refreshPullRequest = useCallback(() => void refreshPr(), [refreshPr])

  const group = useRef<GroupImperativeHandle>(null)
  // The remembered width, kept current as the user drags, and whether the panels are laid out hidden (not rendered from).
  const split = useRef<Layout>(readSplit())
  const laidOutHidden = useRef(hidden)
  const [initialLayout] = useState(() => (hidden ? COLLAPSED_LAYOUT : readSplit()))
  const [switching, setSwitching] = useState(false)
  const [focusKey, setFocusKey] = useState(0)
  useEffect(() => {
    if (!switching) return
    const timer = window.setTimeout(() => setSwitching(false), SWITCH_MS + 40)
    return () => clearTimeout(timer)
  }, [switching])

  // The workspace hides and shows as the session's pills say (something opened, the shown pill pressed…); it glides.
  useEffect(() => {
    if (laidOutHidden.current === hidden) return
    laidOutHidden.current = hidden
    setSwitching(true)
    group.current?.setLayout(hidden ? COLLAPSED_LAYOUT : split.current)
  }, [hidden])

  /** Shows another chat of the session (main remembers it and marks it read); the composer takes the caret. */
  // Stable (as `newChat`): the workspace's chat targets context depends on them.
  const activate = useStableCallback((chatId: ChatId) => {
    if (chatId !== chat.id) report(chatsClient.activate(chatId), 'Could not switch chats')
    setFocusKey((n) => n + 1)
  })
  // Review on the approval row of the browser's full screen: back to the layout, that chat shown, its question taking
  // the keyboard (not the message box: the agent waits on the card).
  const [askFocus, setAskFocus] = useState<{ chat: ChatId; n: number } | null>(null)
  const reviewFromFullScreen = useStableCallback((chatId: ChatId) => {
    leaveFullScreen()
    if (chatId !== chat.id) report(chatsClient.activate(chatId), 'Could not switch chats')
    setAskFocus((f) => ({ chat: chatId, n: (f?.n ?? 0) + 1 }))
  })
  // A capture landed in a chat: shown with the caret in its composer, except in the browser's full screen, which that
  // would end (it shows when the user leaves).
  const captured = useStableCallback((chatId: ChatId) => {
    if (!readFullScreen()) activate(chatId)
  })
  // A chat just opened or reopened: its composer takes the caret once it is on screen (mounted with the key it then had).
  const [focusChat, setFocusChat] = useState<ChatId | null>(null)
  const focusLoaded = useChatLoaded(focusChat)
  const focusReady = !!focusChat && chat.id === focusChat && focusLoaded
  useEffect(() => {
    if (!focusReady) return
    // A frame later: its composer's editor exists by then.
    const frame = requestAnimationFrame(() => {
      setFocusChat(null)
      setFocusKey((n) => n + 1)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusReady])
  const limitNotice = `${MAX_OPEN_CHATS} chats are open. Close one to start another.`

  /**
   * The + (⌘⇧T, the palette, Chat › New Chat): a chat tab at once, on the starting defaults (all still editable in its
   * composer until the first message); the session's empty chat if it has one. With no agent ready, Settings → Agents
   * (unless a capture goes to that empty chat).
   * A chat whose state has not arrived yet (reopened, `chats:get` pending) is not taken for empty: main has the last
   * word (`Session.newChat` returns its empty chat if there is one). A capture's "New chat" (saved attached to no
   * chat) passes it: main attaches it to the chat it opens or shows, and its composer adds the pill.
   */
  const newChat = useStableCallback((capture?: Attachable) => {
    const loaded = readOpenSession()?.chats ?? {}
    const empty = chats.find((c) => {
      const state = loaded[c.id as ChatId]
      return !!state && chatEmpty(c, state)
    })
    if (empty && !capture) return activate(empty.id)
    // In the browser's full screen the notice would sit in the hidden chat pane: it ends first.
    if (full && !empty) {
      leaveFullScreen()
      return setAddNotice(limitNotice)
    }
    // A capture with an empty chat to go to needs no agent: main shows that chat and attaches it there.
    if (noAgentReady(providers) && !empty) return onSettings('agents')
    const model = startingModel(settings, providers, agentCatalogs())
    // A capture's new chat in the browser's full screen: main makes it the active chat, which full screen follows
    // instead of ending (it shows when the user leaves).
    const inFullScreen = !!capture && !!readFullScreen()
    if (inFullScreen && empty?.id !== chat.id) followNextChat()
    void chatsClient
      .create(meta.id, {
        provider: model.provider,
        model: model.model,
        effort: model.effort,
        fast: model.fast,
        permissionMode: settings.defaultPermissionMode,
        // This session holds the project's newest chats, and may not be in the list yet.
        profile: lastProjectProfile([meta, ...sessions.filter((s) => s.id !== meta.id)], meta.project, settings),
        captures: capture ? [capture.id] : undefined
      })
      .then(({ meta: created }) => !inFullScreen && setFocusChat(created.id))
      .catch((err: unknown) => {
        if (inFullScreen) leaveFullScreen()
        setAddNotice(errorMessage(err))
      })
  })
  /** New chat from here, Edit: the chat it made is shown with the caret in its composer; at 6 open chats, New chat says why not. */
  const branchChat = useStableCallback((run: () => Promise<ChatMeta>) => {
    if (full) return setAddNotice(limitNotice)
    void run()
      .then((created) => setFocusChat(created.id))
      .catch((err: unknown) => setAddNotice(errorMessage(err)))
  })
  /** A chat of the session on screen: reopened first when it was closed. */
  const showChat = (chatId: ChatId) => (closed.some((c) => c.id === chatId) ? reopen(chatId) : activate(chatId))
  const reopen = (chatId?: ChatId) => {
    const target = chatId ?? closed[0]?.id
    if (!target) return
    if (full) return setAddNotice(limitNotice)
    void chatsClient
      .reopen(target)
      .then(() => setFocusChat(target))
      .catch((err: unknown) => setAddNotice(errorMessage(err)))
  }
  /**
   * Closes a chat without asking: it comes back from Closed chats with its conversation and draft. One nothing was
   * said in and with no draft, or a branch (Edit, New chat from here) nothing was sent in, draft or not, is deleted
   * instead (main decides and says so). The last open chat and one whose agent works stay.
   */
  const closeChat = (chatId: ChatId) => {
    const target = chats.find((c) => c.id === chatId)
    if (!target || !chatClosable(target, chats.length)) return
    void chatsClient
      .close(chatId, drafts.has(chatId))
      .then(({ deleted }) => deleted && drafts.delete(chatId))
      .catch((err: unknown) => setAddNotice(errorMessage(err)))
  }

  // Go to turn, Previous / Next turn, for the chat on screen when asked (`chat`), and only that one (like `compose`);
  // `n` repeats the same command (Chat's prop).
  const [turnCommand, setTurnCommand] = useState<{ command: TurnCommand; n: number; chat: ChatId } | null>(null)
  // The dictate key, the same way: for the chat on screen only (features/dictation).
  const [dictateCommand, setDictateCommand] = useState<{ command: DictateCommand; n: number; chat: ChatId } | null>(null)

  // Chat commands (the menu's shortcuts, the palette's New chat and Reopen); the browser ones are the workspace's.
  const runCommand = (command: ChatCommand) => {
    switch (command.type) {
      case 'new-chat':
        return newChat()
      case 'reopen-chat':
        return reopen(command.chatId)
      case 'close-chat':
        // ⌥⌘W in a find field is Whole word.
        if (forwardToFind('whole-word')) return
        return closeChat(chat.id)
      case 'cycle-chat': {
        const next = neighbourChat(meta, chat.id, command.offset)
        if (next && next.id !== chat.id) activate(next.id)
        return
      }
      case 'go-to-turn':
      case 'step-turn':
        return setTurnCommand((t) => ({ command, n: (t?.n ?? 0) + 1, chat: chat.id }))
      case 'dictate':
        return setDictateCommand((d) => ({ command, n: (d?.n ?? 0) + 1, chat: chat.id }))
      case 'copy-last-answer':
      case 'branch-last-answer': {
        const answer = lastAnswer(readOpenSession()?.chats[chat.id]?.items ?? [], chat.status === 'running')
        if (!answer) return showError('No answer yet', new Error('This chat has no finished answer to use.'))
        if (command.type === 'copy-last-answer') return copyText(answer.text)
        return branchChat(() => chatsClient.branch(chat.id, answer.upTo, 'after'))
      }
    }
  }

  // Other chats blocked on a permission prompt (bypass chats never ask approvals).
  const waiting = useWaitingElsewhere()
  const pill = (className?: string) => (
    <ApprovalElsewherePill waiting={waiting} project={placeName(meta.project, projects)} onReview={activate} className={className} />
  )
  // The handle glides to the other mode's width; under reduced motion it jumps.
  const panelClass = switching ? 'motion-safe:transition-[flex-grow] motion-safe:duration-180 motion-safe:ease-out' : undefined
  // Text to put in the composer, from the workspace (an empty state's call to action, "Send comments") or the palette;
  // `n` repeats the same text (Chat's prop). It is for the chat on screen when asked (`chat`), and only that one gets it:
  // a chat activated later must not take it again.
  const [compose, setCompose] = useState<{ text: string; append?: true; before?: true; n: number; chat: ChatId } | null>(null)
  const composeText = (text: string, where: { append?: true; before?: true } = {}) => setCompose((c) => ({ text, ...where, n: (c?.n ?? 0) + 1, chat: chat.id }))
  // The chat pane's session requests (commands/session-channel.ts): the composer's text and the chat commands. They
  // arrive through the subscription below; route them to this render's handlers so they see current state.
  const runRequest = (request: ChatPaneRequest) => {
    if (request.kind === 'compose') return composeText(request.text, { append: request.append, before: request.before })
    if (request.kind === 'show-chat') return showChat(request.chatId)
    if (request.kind === 'focus-chat') return setFocusChat(request.chat)
    runCommand(request.command)
  }
  const chatPaneRequest = useRef(runRequest)
  useEffect(() => {
    chatPaneRequest.current = runRequest
  })
  useEffect(() => sessionChannel.subscribe(meta.id, 'chat-pane', (request) => chatPaneRequest.current(request)), [meta.id])
  // Each of these opens its pill in the workspace (`WorkspacePanel` runs the requests), and the workspace with it.
  const commit = () => sessionChannel.post(meta.id, { kind: 'commit' })
  // The agent checks an app it is building: the Artifacts tab shows it, so it renders.
  const showArtifact = (sessionId: string, id: string) => {
    if (sessionId !== meta.id) return
    sessionChannel.post(meta.id, { kind: 'reveal', id, file: '' })
  }
  const showArtifactRef = useRef(showArtifact)
  // A chip in an answer that opens one of this session's artifacts (an app being built's tab).
  const artifactReveal = useMemo(() => ({ sessionId: meta.id, reveal: (id: string) => showArtifactRef.current(meta.id, id), PreviewLinkChip }), [meta.id])
  // The installed apps that open the links of the chats, the documents and the notes (a link's card, its click).
  const appLinks = useAppLinks(meta.id)
  useEffect(() => {
    showArtifactRef.current = showArtifact
  })
  useEffect(
    () =>
      agentArtifactsClient.on('show', (e) => {
        // check_app on a page: the app's preview goes there (its history outlives the preview: lib/app-views.ts).
        if (e.path) viewHistory(appKey({ kind: 'artifact', sessionId: e.sessionId, artifactId: e.artifactId }), e.path).goTo(e.path)
        showArtifactRef.current(e.sessionId, e.artifactId)
      }),
    []
  )
  /** Shows a browser in the workspace, with a new tab on `url` when given. */
  const showBrowser = (id: BrowserId, url?: string) => sessionChannel.post(meta.id, { kind: 'show-browser', id, url })
  const showChanges = () => dispatchPills({ type: 'open', key: tabPill('changes') })
  // The line under every chat's message box: the same in each, since place, branch and pull request are the session's.
  const branchStatus = status ? (
    <BranchStatus
      sessionId={meta.id}
      chatId={chat.id}
      status={status}
      info={pr}
      agentRunning={sessionRunning(meta)}
      askAgent={!((openChats(meta).length > 1 || folderPeers(meta, sessions).length > 0) && !meta.worktree)}
      work={branchWork}
      onCommit={commit}
      onShowChanges={showChanges}
    />
  ) : null
  // Follows the project picked, before the first message too.
  const traced = isTraced(settings, meta.project, !!tracingState?.configured)
  const placeLine = (picking: PlacePicking) => (
    <PlaceLine
      meta={meta}
      project={placeName(meta.project, projects)}
      branch={branch}
      environment={environment}
      place={place}
      picking={picking}
      status={branchStatus}
      onTracing={traced ? () => onSettings(isNoProject(meta.project) ? 'tracing' : projectPage(meta.project), isNoProject(meta.project) ? undefined : 'tab:tracing') : undefined}
    />
  )
  // The chat side of the session bar: pills from two chats on, else "New chat" by name; then Closed chats.
  const chatSide = meta.draft ? null : (
    <>
      {bar.pills && (
        <ChatTabs
          chats={chats}
          activeId={chat.id}
          compact={compact}
          onSelect={activate}
          onRename={(chatId, name) => report(chatsClient.rename(chatId, name), 'Could not rename the chat')}
          onClose={closeChat}
        />
      )}
      {/* No tooltip on the bar: at the limit, or on an error, a click says why in a popover. */}
      <Popover open={addNotice !== null} onOpenChange={(open) => !open && setAddNotice(null)}>
        <PopoverAnchor asChild>
          {bar.newChat ? (
            <Button variant="quiet" size="xs" className="shrink-0 app-no-drag" onClick={() => newChat()}>
              <PlusIcon />
              New chat
            </Button>
          ) : (
            <Button variant="quiet" size="icon-xs" className="shrink-0 app-no-drag" aria-label="New chat" onClick={() => newChat()}>
              <PlusIcon />
            </Button>
          )}
        </PopoverAnchor>
        <PopoverContent align="start" className="w-auto max-w-72" onOpenAutoFocus={(e) => e.preventDefault()}>
          {addNotice}
        </PopoverContent>
      </Popover>
      {bar.closedChats && (
        <div className="flex shrink-0 app-no-drag">
          <ClosedChatsMenu closed={closed} full={full} onReopen={reopen} />
        </div>
      )}
    </>
  )

  return (
    <ChatColorsContext.Provider value={chatsShareBrowsers(meta)}>
    <ArtifactRevealContext.Provider value={artifactReveal}>
    <div className="flex min-w-0 flex-1 flex-col">
    {/* In the browser's full screen the bar steps aside, mounted: the workspace's pills live in its slot. */}
    <div className={cn('contents', fullScreen && 'hidden')}>
      <SessionBar meta={meta} chatPane={pane} workspaceShown={!hidden} chats={chatSide} toggle={<div ref={setToggleSlot} className="contents" />}>
        <div ref={setPillsSlot} className="flex min-w-0 flex-1 items-center" />
      </SessionBar>
    </div>
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 min-w-0 flex-1 *:data-full-screen-aside:invisible *:data-full-screen-aside:absolute"
      groupRef={group}
      defaultLayout={initialLayout}
      onLayoutChanged={(layout, info) => {
        // A drag of the handle is saved; the squeeze from a smaller window and our own setLayout are not.
        if (!info.isUserInteraction) return
        const requested = info.requestedLayout ?? layout
        const isCollapsed = (requested.workspace ?? 0) < 1
        // Dragged closed: the user hid it (what the agent opens then stays hidden); dragged open: it shows.
        // Dragged open with nothing to show: it snaps shut again (the launcher stays).
        if (!isCollapsed && hidden && !pills.order.length) {
          group.current?.setLayout(COLLAPSED_LAYOUT)
          return
        }
        laidOutHidden.current = isCollapsed
        if (isCollapsed !== hidden) dispatchPills(isCollapsed ? { type: 'hide' } : { type: 'show' })
        if (!isCollapsed) {
          split.current = { chat: requested.chat, workspace: requested.workspace }
          writePref(PREFS.sessionSplit, JSON.stringify(split.current))
        }
      }}
    >
      {/* The chat keeps its width in pixels when the window or the sidebar changes; the workspace takes the rest. */}
      {/*
        In the browser's full screen the chat steps aside, mounted (drafts, scroll) and its layout untouched: its content
        is not displayed and its panel (whose display the library sets inline) leaves the row's flow.
      */}
      <ResizablePanel
        id="chat"
        defaultSize="38%"
        minSize={360}
        groupResizeBehavior="preserve-pixel-size"
        className={cn('flex flex-col', panelClass, fullScreen && 'hidden')}
        data-full-screen-aside={fullScreen || undefined}
      >
        {/* data-chat-pane: where Send feedback's capture bar sits, clear of the browser's native view. */}
        <div ref={paneRef} data-chat-pane="" className="relative flex min-h-0 flex-1 flex-col">
          {/* Every open chat's conversation, the active one shown. */}
          <AppLinksContext.Provider value={appLinks}>
          <PaneContext.Provider value={fullScreen ? null : paneEl}>
          {chats.map((c) => {
            const active = c.id === chat.id
            // A chat whose state is not loaded yet (chats:get) shows nothing until it is.
            return (
              <Chat
                key={c.id}
                session={meta}
                chat={c}
                compose={compose?.chat === c.id ? compose : null}
                turnCommand={turnCommand?.chat === c.id ? turnCommand : null}
                dictateCommand={dictateCommand?.chat === c.id ? dictateCommand : null}
                hidden={!active}
                focusKey={active ? focusKey : 0}
                askFocusKey={askFocus?.chat === c.id ? askFocus.n : 0}
                launcherGap={gap}
                banner={
                  !active ? undefined : meta.draft ? (
                    <CreationError id={meta.id} project={isNoProject(meta.project) ? undefined : placeName(meta.project, projects)} onSettings={() => onSettings(projectPage(meta.project))} />
                  ) : (
                    pill('rounded-lg border')
                  )
                }
                recordingIn={browsers.filter((b) => b.driver?.id === c.id && b.state?.recording).map((b) => b.id)}
                onOpenInApp={(href) => {
                  // ⌘/Ctrl-click on a link of the thread: a new tab in the chat's current browser (the agent's page stays), else a
                  // new private browser of the user's; shown.
                  const target = browsers.find((b) => b.driver?.id === c.id)
                  if (target) showBrowser(target.id, href)
                  else
                    report(browsersClient.open(meta.id, { kind: 'private', url: href }).then((id) => showBrowser(id)), 'Could not open a browser')
                }}
                onManageProfiles={() => onSettings('profiles')}
                onSettings={onSettings}
                onOpenFile={(path) => sessionChannel.post(meta.id, { kind: 'open-file', path })}
                onOpenArtifact={(id) => sessionChannel.post(meta.id, { kind: 'reveal', id })}
                onAddAgent={() => onSettings('agents')}
                onEditDefaults={() => onSettings('models')}
                placeLine={placeLine}
                onBranch={branchChat}
                onShowChat={showChat}
              />
            )
          })}
          </PaneContext.Provider>
          </AppLinksContext.Provider>
        </div>
      </ResizablePanel>
      {/* Double-click hides or shows the workspace; dragging past its minimum collapses it. On the new session page it shows only with the workspace. */}
      <ResizableHandle className={cn(fullScreen && 'invisible absolute', meta.draft && hidden && 'invisible')} onDoubleClick={() => dispatchPills(hidden ? { type: 'show' } : { type: 'hide' })} />
      {/* The browser's native view follows its slot through BrowserPanel's ResizeObserver while dragging. */}
      <ResizablePanel
        id="workspace"
        minSize={420}
        collapsible
        collapsedSize={0}
        className={cn('flex', panelClass)}
      >
        <AppLinksContext.Provider value={appLinks}>
        <WorkspacePanel
          status={status}
          onGitChanged={gitChanged}
          onRefreshStatus={refreshStatus}
          onRefreshPr={refreshPullRequest}
          pillsSlot={pillsSlot}
          toggleSlot={toggleSlot}
          launcherSlot={paneEl}
          onCompose={(text) => composeText(text)}
          onShowChat={activate}
          onCaptured={captured}
          onReviewWaiting={reviewFromFullScreen}
          onNewChat={newChat}
          onSettings={onSettings}
        />
        </AppLinksContext.Provider>
      </ResizablePanel>
    </ResizablePanelGroup>
    {draftPlace.dialog}
    </div>
    </ArtifactRevealContext.Provider>
    </ChatColorsContext.Provider>
  )
}
