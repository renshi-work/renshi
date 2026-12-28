import type { Editor } from '@tiptap/react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { activeChat, sessionStatus } from '../../../shared/chats'
import { chatProfile, hasAppTools } from '../../../shared/profiles'
import type { BrowserId } from '../../../shared/core/ids'
import { worktreeBranch, type SessionMeta } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { isNoProject } from '../../../shared/core/no-project'
import { SidebarInset, SidebarProvider } from '@renshi/design/components/sidebar'
import { leaveFullScreen, onFullScreenChange, readFullScreen, useFullScreen } from '@/workspace/full-screen'
import { draftWorkspace } from '@/workspace/pills'
import { Spinner } from '@renshi/design/components/spinner'
import type { AddProjectKind } from '@/lib/add-project'
import { BUILD_APP_SKILL, likelyFirst, rememberStartProject, setAppViewActions, setChatOnScreen, setViewActions, setViewProjects, setViewSessions, useStartSessionPicker, useSpareAppFrames, appsClient, appEditHistory, appEditorKey, AccountDialogs, AppShortcutsSheet, pageOnScreen, runAppCommand, showAppShortcuts } from '../../../features/apps/renderer'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { AppSidebar } from '@/sidebar/AppSidebar'
import { SidebarResizeHandle } from '@/sidebar/SidebarResizeHandle'
import { useSidebarWidth } from '@/sidebar/use-sidebar-width'
import { CommandPalette } from '@/palette/CommandPalette'
import { codeEditorHistory } from '@/components/code-editor/focused-history'
import { readPaletteFocus, type PaletteFocus } from '@/palette/focus'
import { dispatch, type CommandPorts } from '@/commands/dispatch'
import { draftTakes, sessionChannel } from '@/commands/session-channel'
import { artifactFileRequest } from '@/lib/workspace'
import type { ProjectAction } from '@/sidebar/ProjectMenuItems'
import type { SessionAction } from '@/sidebar/SessionMenuItems'
import { SettingsSidebar } from '@/settings/SettingsSidebar'
import { Splash } from '@/screens/Splash'
import { UpdateToast } from '../../../features/updates/renderer'
import { StarPrompt } from '../../../features/star-prompt/renderer'
import { RenshiWelcome, useFirstLaunchPhase } from '../../../features/vqa-import/renderer'
import { findingsClient } from '../../../features/findings/renderer'
import { FeedbackHost, openFeedback, useFeedbackAvailable } from '../../../features/feedback/renderer'
import { openInClient } from '../../../features/open-in/renderer'
import { keepsChatArrows, useChatArrows } from '@/hooks/use-chat-arrows'
import { useOverlayOpen } from '@/hooks/use-overlay-open'
import { useProjects } from '@/hooks/use-projects'
import { agentCatalogs, refreshProviders, useProviders } from '../../../features/agents/renderer'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { useTheme } from '@/hooks/use-theme'
import { useAgentArtifacts, useOpenMeta, useSessionList } from '@/store/sessions/hooks'
import { Onboarding, SetupChecksDialog, setupComplete, useSetupGate, useSystemChecks } from '../../../features/onboarding/renderer'
import { saveOpenFile } from '../../../features/files/renderer'
import { askUnsaved } from '../../../features/project-files/renderer'
import { useLeaving } from './use-leaving'
import { findHost, forwardToFind } from '../../../features/find/renderer'
import { drafts, moveDraft, putDraft } from '@/chat/chats'
import { useNewSessionDialog } from '@/sessions/NewSessionDialog'
import { hasUnsent, unsent, useUnsentSending } from '@/sessions/unsent'
import { createSessionStarter, type StarterPorts } from '@/sessions/start'
import { partsToDoc, textDoc } from '@/chat/composer/message-editor'
import { errorMessage } from '@/lib/errors'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import { skillCommand, useSkillSettings } from '../../../features/skills/renderer'
import { Toaster } from '@renshi/design/components/sonner'
import { AppViewScreens } from '@/screens/AppViewScreen'
import { AppScreen } from '@/screens/AppScreen'
import { orderedSessions, recentProjects } from '@/lib/sessions'
import { cardChat } from '@/lib/session-card'
import { focusSessionSearch } from '@/sidebar/search-focus'
import { SettingsLinkContext } from '@/settings/settings-link-context'
import { appPage, projectPage, type SettingsPageId } from '@/settings/page-ids'
import { cn } from '@/lib/utils'
import { reportScreen } from '../../../features/dev-feedback/renderer'
import { NewSession } from './NewSession'
import { Notifications, openNotifications } from '../../../features/notifications/renderer'
import { configureRoutines, newRoutineText, openRoutines, Routines } from '../../../features/routines/renderer'
import { AppDialogs, useAppDialogs } from './AppDialogs'
import { useAppScreen } from './use-app-screen'
import { useBoot } from './use-boot'
import { SessionView } from './SessionView'
import { Settings } from './Settings'
import { systemClient, chatsClient, projectsClient, sessionsClient, settingsClient } from '@/lib/clients'
import { browsersClient } from '../../../features/browsers/renderer'
import { ignore, report, setErrorReport } from '@/lib/report'

export function App() {
  const sessions = useSessionList()
  const providers = useProviders()
  // Every way a session starts (sessions/start.ts): made once, connected to each render's ports below.
  const [starter] = useState(() => createSessionStarter())
  const {
    screen,
    setScreen,
    activeId,
    active,
    open,
    leaveSession,
    showHome,
    showNotifications,
    showRoutines,
    showAppView,
    showApp,
    showSettings,
    closeSettings,
    leaveForSession,
    remove,
    forget
  } = useAppScreen({ sessions, cancel: starter.cancel })
  // The session on screen: its meta and artifacts only, so a streamed item does not re-render the app.
  const openMeta = useOpenMeta()
  const openArtifacts = useAgentArtifacts()
  // The new session page: its draft is on the session's screen, yet no command or note has a session there; only what
  // opens on the page reaches it (`post`), and Attach to chat (its chat is the one on screen).
  const drafting = screen.kind === 'session' && !!openMeta?.draft
  const onSession = screen.kind === 'session' && !drafting
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Where the keyboard was when the palette opened: its first commands act there.
  const [paletteFocus, setPaletteFocus] = useState<PaletteFocus>({ area: 'chat' })
  // The app's page on screen as it opened (its place): the palette lists what it can do.
  const [palettePage, setPalettePage] = useState<string | null>(null)
  const dialogs = useAppDialogs()
  const projects = useProjects()
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    readPref(PREFS.sidebarOpen, (raw) => raw !== 'false', true),
  )
  const sidebarWidth = useSidebarWidth()
  const settings = useSettings()
  const { appSkills } = useSkillSettings()
  // The project the sidebar's chip shows (null: All projects); one removed since counts as All, and so does No
  // project once no session is there.
  const [chosenProject, setChosenProject] = useState(() => readPref(PREFS.sidebarProject, (raw) => raw, null))
  const chipProject =
    chosenProject && (isNoProject(chosenProject) ? sessions.some((s) => isNoProject(s.project)) : projects.some((p) => p.path === chosenProject)) ? chosenProject : null
  const chooseProject = (path: string | null) => {
    setChosenProject(path)
    writePref(PREFS.sidebarProject, path)
  }
  // The session whose title is a field in the sidebar, and those whose folder is being removed.
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(() => new Set())
  const overlayOpen = useOverlayOpen()
  const lastToggle = useRef(0)
  const boot = useBoot(setScreen)
  // The first launch after the rename covers the window before anything else (features/vqa-import).
  const welcome = useFirstLaunchPhase()
  // Git and a connected agent are required: a dialog blocks the main screen (not Settings, not the splash) until they are there.
  const setup = useSetupGate(
    boot.phase === 'done' &&
      welcome === 'closed' &&
      screen.kind !== 'settings' &&
      screen.kind !== 'onboarding',
  )
  const systemChecks = useSystemChecks()
  const dark = useTheme(settings.theme)

  // ⌘B reaches both the sidebar's own key handler and the menu accelerator
  // (src/main/shell/menu.ts), depending on which view has focus; act on the first only.
  // In the browser's full screen the sidebar steps aside: reaching for it (⌘B, the menu) only leaves full screen, and the
  // pref is never toggled while it is hidden.
  const browserFullScreen = useFullScreen() !== null
  const toggleSidebarTo = (value: boolean) => {
    if (readFullScreen()) return leaveFullScreen()
    setSidebar(value)
  }
  const setSidebar = (value: boolean) => {
    const now = performance.now()
    if (now - lastToggle.current < 150) return
    lastToggle.current = now
    setSidebarOpen(value)
    writePref(PREFS.sidebarOpen, String(value))
  }

  // Most recently used first.
  const orderedProjects = recentProjects(sessions, projects).flatMap((path) =>
    projects.filter((p) => p.path === path),
  )

  /**
   * A project was added: set it up with the agent (or skip). While git or an agent is missing,
   * the onboarding's "Your computer" step comes first.
   */
  const projectAdded = (project: Project) => {
    // A "Start session" waiting for a project goes on there.
    if (starter.projectAdded(project)) return
    if (systemChecks.checks && !setupComplete(systemChecks.checks))
      leaveSession({
        kind: 'onboarding',
        initial: { step: 'computer', project },
      })
    else dialogs.setUp(project)
  }

  /** Adds a project, then offers to set it up with the agent. */
  const addProject = async (kind: AddProjectKind) => {
    if (kind === 'clone') return dialogs.clone()
    const dir = await systemClient.pickFolder()
    if (!dir) return starter.noProjectAdded()
    try {
      dialogs.addError('')
      projectAdded(await projectsClient.add(dir))
    } catch (err) {
      starter.noProjectAdded()
      dialogs.addError(errorMessage(err))
    }
  }

  const startPicker = useStartSessionPicker(hasUnsent)
  const newSessionDialog = useNewSessionDialog()
  // Apps reach Renshi through these (features/apps, its runtime).
  const appSessions = useMemo(
    () =>
      sessions.map((s) => ({
        id: s.id,
        title: s.title,
        project: s.project,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        appItems: s.appItems,
        ...sessionStatus(s),
      })),
    [sessions],
  )
  useEffect(() => setViewSessions(appSessions), [appSessions])
  // Main checks the Browser menu's Full Screen while the browser fills the window.
  useEffect(() => onFullScreenChange((on) => browsersClient.setFullScreen(on)), [])
  useEffect(() => setViewProjects(projects), [projects])
  // Apps' pages in their own frame open on a spare booted at idle (features/apps renderer/host/spare-frames.ts).
  useSpareAppFrames()

  // What the session starter reads and does (sessions/start.ts), from the latest render.
  const startPorts: StarterPorts = {
    settings: () => settings,
    providers: () => providers,
    catalogs: agentCatalogs,
    projects: () => projects,
    orderedProjects: () => orderedProjects,
    sessions: () => sessions,
    openMeta: () => openMeta ?? undefined,
    activeId: active,
    onSessionScreen: () => screen.kind === 'session',
    open,
    leaveFor: (state) => leaveSession({ kind: 'new', ...state }),
    setNewScreen: (state) => setScreen({ kind: 'new', ...state }),
    showHome,
    chipProject: () => chipProject,
    showAllProjects: () => chooseProject(null),
    showAgentSettings: () => showSettings('agents'),
    placeError: dialogs.placeError,
    askProject: (objects, current) =>
      startPicker.ask(likelyFirst(orderedProjects, objects, sessions, current)),
    pickProject: newSessionDialog.ask,
    rememberProject: rememberStartProject,
    addProject: (kind) => void addProject(kind),
    drafts: {
      get: (chat) => drafts.get(chat),
      has: (chat) => drafts.has(chat),
      set: (chat, doc) => void drafts.set(chat, doc),
      put: putDraft,
      move: moveDraft,
      text: textDoc,
      parts: partsToDoc,
    },
    unsent,
    buildAppPrompt: (provider) =>
      `${skillCommand(provider, BUILD_APP_SKILL)} `,
    post: (sessionId, request) => sessionChannel.post(sessionId, request),
    toastError: (title, description) =>
      toast.error(title, { toasterId: RENSHI_TOASTER, description }),
    clients: {
      sessions: sessionsClient,
      projects: projectsClient,
      apps: appsClient,
      chats: chatsClient,
    },
  }
  useEffect(() => starter.connect(startPorts))

  // "Attach to chat" in an app goes to the chat on screen when there is one: the new session page's too (its unsent
  // message), but not while that message is being sent.
  const pageSending = useUnsentSending(drafting ? openMeta?.id : undefined)
  const chatOnScreenId =
    screen.kind === 'session' && !pageSending ? (openMeta?.activeChat ?? null) : null
  useEffect(() => setChatOnScreen(chatOnScreenId), [chatOnScreenId])
  // Apps reach Renshi through these (features/apps, its runtime).
  useEffect(() => {
    setViewActions({
      start: starter.startFromApp,
      open: (id) => void open(id),
      chat: () => {
        const chat = chatOnScreenId && openMeta ? activeChat(openMeta) : null
        return chat && openMeta ? { id: chat.id, provider: chat.provider, project: openMeta.project, skills: hasAppTools(chatProfile(settings, chat)) } : null
      },
      // The chat may have left the screen since: its message box is then not the one to write in.
      write: (chat, text) => {
        if (chat === chatOnScreenId && openMeta) sessionChannel.post(openMeta.id, { kind: 'compose', text, before: true })
      },
      openChat: (chat) => report(starter.showChat(chat), 'Could not open the chat'),
      attach: starter.attachObject
    })
  })

  // A view's ⋯ (in any place) reaches App through this (features/apps, views/app-views.ts).
  useEffect(() => {
    setAppViewActions({
      edit: (installation, prompt) => void starter.editApp(installation, prompt),
      build: starter.buildApp,
      open: showApp,
      settings: (id, target) => showSettings(appPage(id), target),
      openView: (installation, view) => {
        if (view.place === 'sidebar') return showAppView(installation, view.id)
        showApp(installation, view.path, appPage(installation))
      },
    })
  })

  const finishOnboarding = () => {
    if (!settings.onboarded) saveSettings({ type: 'onboarded' })
  }

  const runProjectAction = (action: ProjectAction, path: string) => {
    switch (action) {
      case 'new-session':
        return starter.newSessionIn(path)
      case 'reveal':
        return report(projectsClient.reveal(path), 'Could not show the project folder')
      case 'settings':
        return showSettings(projectPage(path))
      case 'remove':
        return dialogs.removeProject(path)
    }
  }

  /**
   * The unsaved edits of the sessions' files are saved or dropped first, where a file stays once its session is gone: a
   * session's own copy of the project goes with it, as its dialog says.
   */
  const unsavedSettled = (gone: SessionMeta[]) => {
    const kept = gone.filter((s) => !s.worktree && !isNoProject(s.project))
    return kept.length ? askUnsaved(kept.map((s) => s.id)) : Promise.resolve(true)
  }

  const removeProject = async (path: string) => {
    if (!(await unsavedSettled(sessions.filter((s) => s.project === path)))) return
    if (sessions.some((s) => s.project === path && s.id === active()))
      showHome()
    if (screen.kind === 'settings' && screen.page === projectPage(path))
      showSettings('general')
    await projectsClient.remove(path)
  }

  // Main reveals the saved report in the file manager.
  const exportReport = (id: string) => report(findingsClient.exportReport(id), 'Could not export the report')

  // Send feedback (features/feedback): only in a build that can send it. Error toasts get "Report this…".
  const feedbackAvailable = useFeedbackAvailable()
  useEffect(() => setErrorReport(feedbackAvailable ? (error) => void openFeedback('error-toast', error) : null), [feedbackAvailable])

  /** Deletes a session after its confirmation; its card reads "Deleting…" meanwhile. */
  const deleteSession = async (id: string) => {
    if (!(await unsavedSettled(sessions.filter((s) => s.id === id)))) return
    setDeleting((now) => new Set(now).add(id))
    const done = () =>
      setDeleting((now) => {
        const next = new Set(now)
        next.delete(id)
        return next
      })
    report(remove(id).finally(done), 'Could not delete the session')
  }

  const runSessionAction = (action: SessionAction, session: SessionMeta) => {
    switch (action) {
      // In place, in the sidebar (shown for it; Settings has its own sidebar, so it closes first).
      case 'rename':
        if (screen.kind === 'settings') closeSettings()
        // The browser's full screen hides the sidebar: it ends first, so the field is seen.
        leaveFullScreen()
        setSidebar(true)
        return setRenaming(session.id)
      case 'settle':
        return report(sessionsClient.setSettled(session.id, true), 'Could not settle the session')
      case 'unsettle':
        return report(sessionsClient.setSettled(session.id, false), 'Could not bring the session back')
      case 'toggle-unread':
        return report(sessionsClient.setUnread(session.id, !sessionStatus(session).unread), 'Could not mark the session')
      case 'reveal':
        return report(sessionsClient.reveal(session.id), 'Could not show the session folder')
      case 'export':
        return exportReport(session.id)
      case 'delete':
        return dialogs.delete(session)
    }
  }

  const step = (delta: number) => {
    const list = orderedSessions(sessions, chipProject)
    if (!list.length) return
    const index = list.findIndex((s) => s.id === activeId)
    const next =
      index === -1
        ? delta > 0
          ? 0
          : list.length - 1
        : (index + delta + list.length) % list.length
    void open(list[next].id)
  }

  // The chat the toolbar, composer and agent commands act on.
  const chat = openMeta && !drafting ? activeChat(openMeta) : null

  /** Asks for the project when there are several, the one chosen in the sidebar's chip first. */
  const newSession = (text?: string) => void starter.newSession({ current: chipProject ?? undefined, text })

  // The routines' screen and cards reach App through these (features/routines, its host).
  useEffect(() =>
    configureRoutines({
      show: (id) => {
        openRoutines(id)
        showRoutines()
      },
      openSession: (id) => void open(id),
      newSession
    })
  )

  // What the menu's and the palette's commands read and do (commands/dispatch.ts), rebuilt each render; menu commands
  // arrive through the long-lived subscription below, so it reads the latest through this ref.
  const ports: CommandPorts = {
    activeId: drafting ? null : activeId,
    // The new session page's too: its browsers take the menu's capture tools (`draftTakes`).
    onSessionScreen: screen.kind === 'session',
    composerOnScreen: screen.kind === 'session',
    chat: chat && { id: chat.id, status: chat.status },
    gated: setup.blocked || screen.kind === 'onboarding' || welcome !== 'closed',
    sidebarOpen,
    dark,
    bookmarksBar: !!settings.bookmarksBar,
    focusedBrowser: () =>
      (
        document.activeElement?.closest(
          '[data-browser-id]',
        ) as HTMLElement | null
      )?.dataset.browserId as BrowserId | undefined,
    appHistory: appEditHistory,
    appEditorKey,
    keepsArrow: keepsChatArrows,
    focusedEditor: () => {
      const editor = (
        document.activeElement?.closest('.ProseMirror') as
          (HTMLElement & { editor?: Editor }) | null
      )?.editor
      if (!editor) return codeEditorHistory(document.activeElement)
      return {
        isDestroyed: editor.isDestroyed,
        isEditable: editor.isEditable,
        undo: () => void editor.commands.undo(),
        redo: () => void editor.commands.redo(),
      }
    },
    newSession: (project) => (project ? starter.newSessionIn(project) : newSession()),
    newSessionWith: newSession,
    open: (id, chatId) => void open(id, chatId),
    step,
    goToSession: (index) => {
      const target = orderedSessions(sessions, chipProject)[index]
      if (target) void open(target.id)
    },
    showSettings: (page, target) => showSettings(page as SettingsPageId | undefined, target),
    showNotifications: (id) => {
      openNotifications(id)
      showNotifications()
    },
    showRoutines,
    newRoutine: () => newSession(newRoutineText(settings, providers)),
    showApp: (installation) => showApp(installation),
    runAppCommand,
    showAppShortcuts,
    togglePalette: (page) => {
      if (!paletteOpen) {
        const app = pageOnScreen()
        setPalettePage(app?.place ?? null)
        setPaletteFocus(readPaletteFocus(onSession ? openMeta : null, page, app))
      }
      setPaletteOpen(!paletteOpen)
    },
    setSidebar: toggleSidebarTo,
    searchSessions: () => {
      // The browser's full screen hides the sidebar: it ends first, so the field is seen.
      leaveFullScreen()
      setSidebar(true)
      // Settings has its own sidebar: back to where it was opened from, where the field is.
      if (screen.kind === 'settings') closeSettings()
      focusSessionSearch()
    },
    addProject: () => void addProject('folder'),
    cloneRepo: dialogs.clone,
    sessionAction: runSessionAction,
    exportReport,
    openFeedback: (entry, error) => void openFeedback(entry, error),
    setTheme: (theme) => saveSettings({ type: 'preference', key: 'theme', value: theme }),
    refreshAgents: () => void refreshProviders(),
    find: {
      command: (command) => findHost()?.command(command),
      forward: forwardToFind,
    },
    saveFile: saveOpenFile,
    // The new session page takes what opens there (`draftTakes`); the rest comes with its first message.
    post: (request) => {
      // Its message box takes the dictate key too.
      const dictate = request.kind === 'chat' && request.command.type === 'dictate'
      if (activeId && (!drafting || dictate || (openMeta?.draft && draftTakes(request, draftWorkspace(openMeta.draft))))) sessionChannel.post(activeId, request)
    },
    clients: {
      chats: chatsClient,
      openIn: openInClient,
      browsers: browsersClient,
      system: systemClient,
      settings: settingsClient,
    },
  }
  useChatArrows((offset) => dispatch({ type: 'cycle-chat', offset }, 'menu', ports))
  const portsRef = useRef(ports)
  useEffect(() => {
    portsRef.current = ports
  })

  // Main's events: the sessions' state is the session store's (store/sessions); here the menu's commands, and a session
  // deleted under the user.
  useEffect(() => {
    const offCommands = systemClient.on('command', ({ command }) =>
      dispatch(command, 'menu', portsRef.current),
    )
    const offDeleted = sessionsClient.on('deleted', ({ sessionId }) => {
      unsent.forget(sessionId)
      // Deleted under the user (a blank session the launch cleaned up): nothing is left to show.
      if (forget(sessionId) && !starter.isReplacing(sessionId)) showHome()
    })
    return () => {
      offCommands()
      offDeleted()
    }
  }, [showHome, starter, forget])

  useLeaving()
  // A draft that became a session is in the list.
  useEffect(() => {
    for (const { id } of sessions) unsent.created(id)
  }, [sessions])
  // First messages that came back while no window could show them (the app stopped as their session was being made).
  useEffect(() => {
    sessionsClient
      .drafts()
      .then((returned) => {
        for (const { meta, parts } of returned) {
          if (unsent.has(meta.id)) continue
          unsent.add(meta)
          drafts.set(meta.activeChat, partsToDoc(parts, () => ''))
        }
      })
      .catch(ignore)
  }, [])

  // What is on screen, for the notes of the dev feedback widget (dropped from production builds).
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const meta = openMeta?.id === activeId ? openMeta : undefined
    reportScreen({
      screen: screen.kind,
      settingsPage: screen.kind === 'settings' ? screen.page : undefined,
      newSession: screen.kind === 'new' ? screen.state : undefined,
      session:
        onSession && activeId
          ? {
              id: activeId,
              title: meta?.title,
              project: meta?.project,
              branch:
                meta?.worktree ? worktreeBranch(meta.worktree) : meta ? 'project folder' : undefined,
            }
          : undefined,
      sidebarOpen,
    })
  })

  // Esc leaves settings, back to the session it was opened from.
  useEffect(() => {
    if (screen.kind !== 'settings' || overlayOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeSettings()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen.kind, overlayOpen, closeSettings])

  return (
    <SidebarProvider
      open={sidebarOpen && !browserFullScreen}
      onOpenChange={toggleSidebarTo}
      style={{ '--sidebar-width': `${sidebarWidth.width}px` } as CSSProperties}
      // While the edge is dragged (`SidebarResizeHandle`): no slide, no text selection, the resize cursor everywhere.
      className="h-full min-h-0 data-resizing:select-none data-resizing:**:cursor-col-resize data-resizing:**:data-[slot=sidebar-container]:transition-none data-resizing:**:data-[slot=sidebar-gap]:transition-none"
    >
      {screen.kind === 'onboarding' ? null : screen.kind === 'settings' ? (
        <SettingsSidebar
          page={screen.page}
          projects={orderedProjects}
          backLabel={screen.fromSession ? 'Back to session' : 'Back'}
          onNavigate={(page, target) =>
            showSettings(page, target, screen.fromSession)
          }
          onBack={closeSettings}
        />
      ) : (
        <AppSidebar
          className={cn(boot.phase !== 'loading' && 'animate-boot-in')}
          sessions={sessions}
          projects={projects}
          providers={providers}
          activeId={activeId}
          drafting={drafting}
          notifications={screen.kind === 'notifications'}
          onNotifications={() => {
            openNotifications()
            showNotifications()
          }}
          routines={screen.kind === 'routines'}
          onRoutines={showRoutines}
          appView={screen.kind === 'app-view' ? screen.view : undefined}
          onAppView={showAppView}
          project={chipProject}
          onProject={chooseProject}
          renaming={renaming}
          onRenameDone={(id, title) => {
            setRenaming(null)
            if (title) report(sessionsClient.rename(id, title), 'Could not rename the session')
          }}
          deleting={deleting}
          // On the chat that needs the user (`cardChat`), not the one looked at last.
          onOpen={(session) => void open(session.id, cardChat(session).id)}
          onNew={() => newSession()}
          onSettings={showSettings}
          onPalette={() => dispatch({ type: 'palette' }, 'palette', ports)}
          onFeedback={feedbackAvailable ? () => void openFeedback('sidebar') : undefined}
          onAction={runSessionAction}
          onAddProject={(kind) => void addProject(kind)}
          onProjectAction={runProjectAction}
        />
      )}
      {screen.kind !== 'onboarding' && (
        <SidebarResizeHandle width={sidebarWidth.width} onSave={sidebarWidth.save} onReset={sidebarWidth.reset} />
      )}
      <SidebarInset
        className={cn(
          'min-w-0 flex-row overflow-hidden',
          boot.phase !== 'loading' && 'animate-boot-in delay-100',
        )}
      >
        {/* Sidebar views stay mounted (hidden) a while after another screen replaces them. */}
        <AppViewScreens
          shown={
            screen.kind === 'app-view'
              ? { installation: screen.installation, view: screen.view }
              : null
          }
          onGone={showHome}
        />
        {screen.kind === 'onboarding' ? (
          <Onboarding
            initial={screen.initial}
            onStart={(request) => {
              finishOnboarding()
              void starter.startSession(request)
            }}
            onSkip={(project) => {
              finishOnboarding()
              starter.enterProject(project)
            }}
            onNamed={showHome}
            onGitSettings={() => showSettings('git', 'git-executable')}
          />
        ) : screen.kind === 'new' ? (
          <NewSession
            status={screen}
            projects={orderedProjects}
            onNew={starter.newSessionIn}
            onRetry={(project, retry) => void starter.retry(project, retry)}
            onAddProject={(kind) => void addProject(kind)}
            onSettings={() =>
              showSettings(
                screen.state === 'idle' || !screen.project
                  ? 'general'
                  : projectPage(screen.project.path),
              )
            }
          />
        ) : screen.kind === 'app' ? (
          <AppScreen
            key={`${screen.installation}:${screen.path ?? ''}`}
            installation={screen.installation}
            path={screen.path}
            from={screen.from}
            opened={screen}
            onBack={(to) =>
              to === 'notification-center'
                ? showNotifications()
                : showSettings(to)
            }
            onGone={showHome}
          />
        ) : screen.kind === 'notifications' ? (
          <Notifications onSettings={() => showSettings('notifications')} />
        ) : screen.kind === 'routines' ? (
          <Routines onSettings={showSettings} />
        ) : screen.kind === 'app-view' ? null : screen.kind === 'settings' ? (
          <Settings
            page={screen.page}
            target={screen.target}
            providers={providers}
            onRefreshProviders={refreshProviders}
            onRemoveProject={dialogs.removeProject}
            onNavigate={showSettings}
            leaveForSession={leaveForSession}
          />
        ) : openMeta ? (
          <SettingsLinkContext.Provider
            value={{
              project: openMeta.project,
              appSkills,
              openSettings: (page, target) => showSettings(page, target, true),
            }}
          >
            <SessionView
              key={openMeta.id}
              onSettings={(page, target) => showSettings(page, target, true)}
              onReconfigure={(change) => starter.reconfigure(openMeta, change)}
              onMoveDraft={(project, beforeMove) => starter.moveDraft(openMeta, project, beforeMove)}
            />
          </SettingsLinkContext.Provider>
        ) : (
          <div className="m-auto">
            <Spinner />
          </div>
        )}
      </SidebarInset>

      {/* Sized to the sidebar's foot: clear of the embedded browser (a native view over the renderer) while the sidebar is open. */}
      {/* An update that is ready waits until the first-launch screen is gone. */}
      {welcome === 'closed' && <UpdateToast />}
      {welcome === 'closed' && <StarPrompt />}
      {/* Renshi's own toasts (toasterId RENSHI_TOASTER); an app's go to the Toaster its host mounts. */}
      <Toaster id={RENSHI_TOASTER} theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'} />
      <SetupChecksDialog
        open={setup.blocked}
        checks={setup.checks}
        checking={setup.checking}
        onOpenSettings={showSettings}
      />
      <RenshiWelcome
        onSettings={({ page, target }) => showSettings(page, target)}
        onKeysChanged={refreshProviders}
      />
      {boot.phase !== 'done' && (
        <Splash
          leaving={boot.phase === 'leaving'}
          onIntroEnd={boot.introEnded}
          onGone={boot.gone}
        />
      )}

      {startPicker.picker}
      {newSessionDialog.dialog}
      <CommandPalette
        open={paletteOpen && welcome === 'closed'}
        onOpenChange={setPaletteOpen}
        sessions={sessions}
        project={chipProject}
        projects={orderedProjects}
        active={onSession ? (openMeta ?? null) : null}
        draft={drafting ? openMeta : null}
        focus={paletteFocus}
        page={palettePage}
        artifacts={openArtifacts}
        onCommand={(command) => dispatch(command, 'palette', ports)}
      />
      <AppShortcutsSheet />
      <AccountDialogs />
      <FeedbackHost chatId={onSession ? (chat?.id ?? null) : null} />
      <AppDialogs
        dialogs={dialogs}
        sessions={sessions}
        projects={projects}
        starter={starter}
        onDeleteSession={(id) => void deleteSession(id)}
        onRemoveProject={(path) => void removeProject(path)}
        onProjectAdded={projectAdded}
        onShowFile={(tab, id, file) => {
          if (id !== activeId || screen.kind !== 'session') void open(id)
          sessionChannel.post(id, tab === 'artifacts' ? artifactFileRequest(file) : { kind: 'open-file', path: file })
        }}
      />
    </SidebarProvider>
  )
}
