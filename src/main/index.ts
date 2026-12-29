// First: a second instance exits, then the pre-rename data folder moves before anything opens userData.
import { launchBlocked, primaryInstance, quitIfLegacyAppOpen } from './shell/app-identity'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { app, autoUpdater, BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage, nativeTheme, Notification, protocol, shell, webContents, type NativeImage, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { IS_MAC } from '../shared/core/platform'
import { profileTelemetry, resolveProfile } from '../shared/profiles'
import {
  browserExtensionsHandlers,
  browsersHandlers,
  ChromeImports,
  chromeImportHandlers,
  chromeUserAgent,
  clearPartition,
  dropHistory,
  identityCookies,
  importVisits,
  createChromeReader,
  devChromeRoot,
  onHistoryChange,
  setHistoryRoot,
  type ChromeReader
} from '../features/browsers/main'
import { identityPartition } from '../features/browsers/shared'
import { ARTIFACT_SCHEME, ensureFilesDir, LEGACY_ARTIFACT_SCHEME, serveArtifactFile, serveSessionFile } from './sessions/files'
import { agentsHandlers, CATALOG_PROBES, codexChatgptSignIn, configureAgents, connectionFingerprint, installAgent, onCodexSignIn, openChatCodexAppServer, invalidateProviderStatus, providerStatuses, refreshCodexSignIn, secretInUse, setConnectionSecret, signIn, startAgentCatalogs, startCodexWorkspaces, writeText } from '../features/agents/main'
import { computerChecks, createSystemChecks } from '../features/onboarding/main'
import { checkedOut, defaultBase, githubRepos, githubUser, hasCommits, listBranches } from './platform/git'
import { branchList, refreshBranches } from './projects/branches'
import { adoptUserPath, fileManagerName, findOnPath, osName, ghInstallHint, installCommand, isLinux, isMac, isWindows, runInTerminal, screenRecordingAllowedNow, setCorruptListener, setToolOverrides, shellInvocation, type CorruptFile } from './platform'
import { contractServer, emitter, type EventSender } from './ipc/contract'
import { chatsHandlers } from './ipc/chats'
import { projectsHandlers } from './ipc/projects'
import { sessionsHandlers } from './ipc/sessions'
import { settingsHandlers } from './ipc/settings'
import { systemHandlers } from './ipc/system'
import { attachablesHandlers } from './ipc/attachables'
import { attachableMainFile } from './attachables'
import { attachableTitle, type Attachable } from '../shared/attachables'
import { CONTRACTS } from '../shared/contracts'
import { downloadsHandlers } from '../features/downloads/main'
import { clipboardFilePaths, uploadsHandlers, writeClipboardFiles } from '../features/uploads/main'
import { testsHandlers } from '../features/tests/main'
import { findingsHandlers } from '../features/findings/main'
import { feedbackHandlers, recordingGate } from '../features/feedback/main'
import { askScreenAccess, openScreenRecordingSettings, screenAccess } from './shell/screen-recording'
import { conversationLines } from './chats/handover'
import { agentArtifactsHandlers } from '../features/agent-artifacts/main'
import { capturesHandlers } from '../features/captures/main'
import { createUpdater, electronUpdateSource, installedFromDeb, updateAvailability, updatesHandlers } from '../features/updates/main'
import { createTracing, quitFlush, tracingHandlers } from '../features/tracing/main'
import { createAppleEngine, createDictation, createDictationKeys, createLocalEngine, createModelStore, dictationHandlers } from '../features/dictation/main'
import { microphone } from './shell/microphone'
import { chatgptSkillsHandlers, createChatgptSkills } from '../features/skills/main'
import { setChatgptSkills } from './sessions/skills'
import { createNotificationCenter, electronNotifications, notificationsHandlers } from '../features/notifications/main'
import { createRoutineCenter, routinesHandlers } from '../features/routines/main'
import { addProject, cloneProject, detectAllProjectTests, getProject, listProjects, noProjectDir, noticeRepository, onProjectsChange, reposDir, workspacesDir } from './projects/projects'
import { isNoProject } from '../shared/core/no-project'
import type { Project } from '../shared/core/projects'
import { createChatArrows } from './shell/chat-arrows'
import { dataFileKind } from './shell/data-file-kind'
import { claimFrameSlots } from './shell/frame-slots'
import { guardClose, Leaving } from './shell/leaving'
import { hideWindow, keepsWindow } from './shell/kept-window'
import { AT_LOGIN, followLoginSetting, openedAtLogin } from './shell/login-item'
import { installMenu } from './shell/menu'
import { favicon, linksHandlers, webGet } from '../features/links/main'
import { notesFiles, notesHandlers } from '../features/notes/main'
import { readFileContent } from '../features/files/main'
import { projectFilesHandlers } from '../features/project-files/main'
import { quotesHandlers } from '../features/quotes/main'
import { codexPluginsHandlers, configureCodexPlugins } from '../features/codex-plugins/main'
import { cleanError, mcpServersHandlers } from '../features/mcp-servers/main'
import { ResultPages, resultFrameKind, resultsHandlers, serveResultPages, watchResultPages } from '../features/interactive-results/main'
import { changesHandlers, nodeGit } from '../features/changes/main'
import { TerminalManager, nodePty, terminalHandlers } from '../features/terminal/main'
import { defaultBrowserName, openIn, openInApps, openInHandlers, openUrlIn, warmUpBrowsers, webBrowsers } from '../features/open-in/main'
import { appExtensionInstaller, SessionManager } from './sessions/manager'
import { agentEnv, applySettingsAction, ensureSettingsFile, getSettings, onSettingsChange, resetSettings, settingsFile } from './settings'
import { scrubSwitches } from './shell/launch-switches'
import { playSound } from './shell/sound'
import { createTray } from './shell/tray'
import { routinesHost } from './routines-host'
import { loadWindowPage, onWindowReload } from './shell/window-load'
import {
  appFrameKind,
  appNotificationSources,
  appsHandlers,
  appKeyInUse,
  appPageClosed,
  appToolFile,
  captureWindow,
  checkInstalledKeys,
  configureApps,
  pushServerLists,
  endPrograms,
  installPreinstalledApps,
  noteClaudeServers,
  noteAppSkills,
  onPreviewSourcesChange,
  previewAlertSettings,
  previewNotificationSources,
  recoverApps,
  refreshConnectors,
  serveAppFrames,
  setPreviewNotificationCheck,
  setServerNotifications,
  startUpdateChecks,
  tellAppsSessionDeleted
} from '../features/apps/main'
import { appKey, sessionInfo, type UsageFacts } from '../features/apps/shared'
import { secretStore } from './shell/secrets'
import { createVqaImport, vqaImportHandlers, vqaImportHost } from '../features/vqa-import/main'
import { AGENT_NAMES } from '../features/agents/shared'
import type { ProviderId } from '../shared/core/agents'
import { appLog, flushTelemetry, initTelemetry, installAppLog, reportError, reportUnreadableFile, sendFeedback, sentryOn, setLogRoots, track } from './telemetry'
import { redactPaths, type RedactRoots } from './telemetry/app-log'
import { telemetryScope } from './telemetry/scope'
import appIcon from '../../build/icon.png?asset'
import { errorMessage } from '../shared/core/errors'
import { SHORTCUTS } from '../shared/core/shortcuts'

// A second instance, or the earlier app still open: the launch stops at ready, nothing reported or written meanwhile.
if (primaryInstance && !launchBlocked()) {
  initTelemetry()
  installAppLog()
}

/** The folders the app log and Send feedback's chat text never name: each becomes a word. */
const redactRoots = (): RedactRoots => [
  { path: homedir(), as: '~' },
  { path: app.getPath('userData'), as: '<data>' },
  { path: app.getAppPath(), as: '<app>' },
  { path: workspacesDir(), as: '<workspaces>' },
  { path: reposDir(), as: '<repos>' },
  { path: noProjectDir(), as: '<no-project>' },
  ...listProjects().map((p) => ({ path: p.path, as: '<project>' }))
]
setLogRoots(redactRoots)

/**
 * Data files found unreadable at launch (settings, projects, sessions, conversations, notifications), each kept aside
 * by platform/json-file.ts: listed in one dialog once the window is up. Files read later are only logged and reported.
 */
let unreadAtLaunch: CorruptFile[] | null = []
setCorruptListener((problem) => {
  reportUnreadableFile(dataFileKind(problem.file), problem.error)
  unreadAtLaunch?.push(problem)
})

function tellUnreadableFiles(win: BrowserWindow | undefined) {
  const problems = unreadAtLaunch ?? []
  unreadAtLaunch = null
  if (!win || !problems.length) return
  const lines = problems.map((p) => `• ${dataFileKind(p.file)}: ${p.aside ? `kept as ${basename(p.aside)}` : 'no copy could be kept'}`)
  const shown = problems.find((p) => p.aside)?.aside
  void dialog
    .showMessageBox(win, {
      type: 'warning',
      message: 'Renshi could not read some saved data',
      detail: `It started without it. Nothing was lost: the file is kept as it was.\n\n${lines.join('\n')}`,
      buttons: shown ? [`Show in ${fileManagerName()}`, 'OK'] : ['OK'],
      defaultId: shown ? 1 : 0,
      cancelId: shown ? 1 : 0
    })
    .then(({ response }) => {
      if (shown && response === 0) shell.showItemInFolder(shown)
    })
}

// The platform folder never reads the settings: it asks here where the user pointed git and the agents' CLIs.
setToolOverrides((id) => getSettings().executables[id])

// The keychain stores of the agents' and the apps' keys (features/agents, features/apps, features/vqa-import).
const agentSecrets = secretStore('agent-secrets.json')
const appSecrets = secretStore('app-secrets.json')
// The keys of the user's tracing tool (features/tracing): its own store, apart from the agents' and the apps'.
const tracingSecrets = secretStore('tracing-secrets.json')

// The agents (features/agents): their runners, statuses and connections read the settings and keychain through this.
configureAgents({
  appVersion: app.getVersion(),
  settings: getSettings,
  onSettingsChange,
  agentEnv,
  secrets: agentSecrets,
  keysFolder: join(app.getPath('userData'), 'agent-keys'),
  modelsFile: join(app.getPath('userData'), 'agent-models.json'),
  catalogsChanged: (catalogs) => events.agents.catalogsChanged({ catalogs }),
  codexWorkspacesChanged: (workspaces) => {
    events.agents.codexWorkspacesChanged({ workspaces })
    // Another Codex workspace has skills of its own; mid-switch the sign-in is not settled yet.
    if (!workspaces.change) chatgptSkills.check()
  },
  openExternal: (url) => shell.openExternal(url),
  track,
  noteClaudeServers,
  statusesChanged: (providers) => events.system.providers({ providers })
})
// Codex's plugins (features/codex-plugins): read on a short app-server with a chat's env, again after a Codex workspace switch.
configureCodexPlugins({ open: openChatCodexAppServer, fingerprint: () => connectionFingerprint('codex') })

// No debugging port: Playwright drives the session browsers through the CDP bridge
// (features/browsers/main/cdp-bridge.ts), and a packaged Renshi relaunched with one opens none, nor with switches that
// weaken its pages and requests (the sandbox's kept on Linux, where the AppImage needs --no-sandbox: launch-switches.ts).
for (const name of scrubSwitches(app.isPackaged, (switchName) => app.commandLine.hasSwitch(switchName), isLinux)) {
  app.commandLine.removeSwitch(name)
}

// Artifact videos and images load from renshi-artifact:// (see serveArtifactFile), apps' pages from renshi-app://
// (features/apps, docs/adr/0007); only the app window's (default) session handles them, not the embedded browsers'
// partitions.
const guardFrames = claimFrameSlots(
  [
    { scheme: ARTIFACT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
    // Legacy vQA name, kept for data saved before the rename (notes and documents holding vqa-artifact:// pictures).
    { scheme: LEGACY_ARTIFACT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
  ],
  [appFrameKind, resultFrameKind]
)

/** The pages MCP servers ship for a tool's result, served on renshi-result:// (features/interactive-results, docs/adr/0011). */
const resultPages = new ResultPages()

let manager: SessionManager | null = null

/** What holds the window while files have unsaved edits; each window has its own. */
let leaving: Leaving | null = null
/** The app is quitting (⌘Q, the menu, the OS closing the session), not just closing its window. */
let quitting = false
app.on('before-quit', () => (quitting = true))
// An update on macOS closes the window before it quits the app: no `before-quit` yet, and the window must not just hide.
autoUpdater.on('before-quit-for-update', () => (quitting = true))
/** The window is off the screen on purpose (closed while a routine waits, or opened at login): the Dock or the tray brings it back. */
let windowKept = false
/** Whether the app may quit or restart: the files with unsaved edits were saved or dropped, or there are none. */
const mayQuit = async () => (await leaving?.mayLeave()) ?? true

// The `--background` token of each theme (packages/design/src/styles/theme.css), so the
// window never flashes a different color before the renderer paints.
const WINDOW_BACKGROUND = { dark: '#09090b', light: '#ffffff' }
// Its `--foreground`, for the window controls Windows and Linux draw over the page.
const WINDOW_FOREGROUND = { dark: '#fafafa', light: '#09090b' }

function darkTheme() {
  const theme = getSettings().theme
  return theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)
}

function windowBackground() {
  return darkTheme() ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light
}

/**
 * Windows and Linux: no native title bar; the OS draws its minimize / maximize / close
 * buttons over the top-right corner of the page (Window Controls Overlay), as tall as the
 * app's header row (h-11) and transparent so the header under them shows through. The
 * renderer keeps that corner free (TitleBarSpacer).
 */
function titleBarOverlay() {
  return { color: '#00000000', symbolColor: darkTheme() ? WINDOW_FOREGROUND.dark : WINDOW_FOREGROUND.light, height: 44 }
}

/** Send feedback's one-time grant for the window to record itself (`prepareRecording` arms it). */
const windowRecording = recordingGate()

/** `hidden`: the computer opened Renshi at login, its window waits to be asked for. */
async function createWindow({ hidden = false } = {}) {
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1000,
    minHeight: 640,
    title: 'Renshi',
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const } : { titleBarStyle: 'hidden' as const, titleBarOverlay: titleBarOverlay() }),
    backgroundColor: windowBackground(),
    // Shown on ready-to-show (below), once the renderer has painted its first frame.
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Chromium's PDF viewer, for downloaded PDFs in the Downloads tab.
      plugins: true,
      // Read by the preload as `api.homeDir` (a sandboxed preload has no `os`).
      additionalArguments: [`--renshi-home=${homedir()}`],
      // A sandboxed frame (an app's page, docs/adr/0007) takes focus only after a click or key in it. Unsandboxed
      // frames (artifacts) are not concerned.
      enableBlinkFeatures: 'BlockingFocusWithoutUserActivation'
    }
  })

  // The app UI never navigates away or opens windows; external links go to the OS browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  guardFrames(win.webContents)
  watchResultPages(win, resultPages, events.interactiveResults)
  // Send feedback's Record: the window's own page, just after Record, records this window and nothing else. Every
  // other request to record the screen (an app's frame, any page) is refused, as with no handler.
  win.webContents.session.setDisplayMediaRequestHandler((request, callback) =>
    callback(windowRecording.allows(request, win.webContents.mainFrame) ? { video: { id: win.getMediaSourceId(), name: 'Renshi' } } : null)
  )

  windowKept = hidden
  if (!hidden) win.once('ready-to-show', () => win.show())
  const shown = () => {
    windowKept = false
    tray.sync()
    manager?.windowShown()
  }
  win.on('show', shown)
  win.on('restore', shown)
  // Windows shuts down or logs off: it must not be held by a window that only hides.
  if (isWindows) win.on('session-end', () => (quitting = true))

  const own = new Leaving({
    ask: (id) => events.system.leaving({ id }),
    stuck: async () => {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Renshi is not responding',
        detail: 'Some files have unsaved edits. Renshi keeps a copy of them and shows it when you open their session again.',
        buttons: ['Wait', 'Close anyway'],
        defaultId: 0,
        cancelId: 0
      })
      return response === 1 ? 'leave' : 'wait'
    },
    show: () => {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms)
  })
  leaving = own
  guardClose(win, own, {
    quitting: () => quitting,
    quit: () => app.quit(),
    stayed: () => (quitting = false),
    hides: () => keepsWindow({ mac: isMac, waiting: routines.waiting(), keepRunning: getSettings().keepRunning }),
    hide: () =>
      hideWindow(win, () => {
        windowKept = true
        tray.sync()
      })
  })
  win.webContents.on('render-process-gone', () => own.pageGone())

  if (!isMac) {
    // The application menu stays set (its accelerators are the app's shortcuts) but its bar is
    // never drawn, not even on Alt: the sidebar header is the title bar.
    win.setMenuBarVisibility(false)
    const restyle = () => {
      if (!win.isDestroyed()) win.setTitleBarOverlay(titleBarOverlay())
    }
    const offSettings = onSettingsChange(restyle)
    nativeTheme.on('updated', restyle)
    win.on('closed', () => {
      offSettings()
      nativeTheme.off('updated', restyle)
    })
  }

  // Keys a service stopped accepting show on their installation's page.
  setTimeout(() => void checkInstalledKeys().catch((err) => console.warn('App keys check:', err)), 5_000)
  // The apps' servers listed again: tools a vendor added, a server that went down.
  setTimeout(() => void refreshConnectors().catch((err) => console.warn('App connectors:', err)), 6_000)
  manager = new SessionManager(win, {
    closeTerminals: (id) => terminals.closeSession(id),
    deleted: (id) => void tellAppsSessionDeleted(id),
    routines,
    chatGone: (sessionId, chatId) => resultPages.revokeOwned({ sessionId, chatId }),
    tracer: tracing
  })
  await manager.start()
  win.on('closed', () => {
    windowKept = false
    // Before the agents go: the next launch says what became of the runs that were going.
    if (quitting) routines.stop()
    resultPages.revokeAll()
    manager?.shutdown()
    manager = null
    if (leaving === own) leaving = null
  })

  onWindowReload(win.webContents, () => {
    own.pageGone()
    appPageClosed()
    resultPages.revokeAll()
    manager?.windowReloaded()
    dictation.windowReloaded()
  })

  const devServer = process.env.ELECTRON_RENDERER_URL
  await loadWindowPage(win, {
    load: () => (devServer ? win.loadURL(devServer) : win.loadFile(join(import.meta.dirname, '../renderer/index.html'))),
    report: reportError,
    log: console.error
  })
  // The sessions are there (again): what came due meanwhile runs now.
  if (manager) routines.sessionsReady()
}

/** Brings the window forward, hidden, minimized or closed (macOS) as it may be. */
async function showWindow() {
  const win = appWindow()
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/** What the saved sessions and settings say the user did before this version (the apps that come preinstalled). */
function usedBefore(from: SessionManager): UsageFacts {
  const { onboarded, projects } = getSettings()
  const all = from.list()
  const has = (kind: Attachable['kind'], sent = false) =>
    all.some((meta) => from.session(meta.id).attachables.list.some((a) => a.kind === kind && (!sent || ('sent' in a && !!a.sent))))
  return {
    newUser: !onboarded && !all.length,
    testBatch: has('test-batch'),
    // Went out with a message: one only ticked and taken off again is no proof.
    testCases: has('test-cases', true),
    testConfig: Object.values(projects).some((p) => !!p.testConfig)
  }
}

/** A chat's profile for telemetry (`profileTelemetry`): its id, hashed by `track`, and who made it; never its name or text. */
const telemetryProfile = (id: string | undefined) => profileTelemetry(resolveProfile(getSettings(), id ?? getSettings().defaultProfile))

/** The notification whose banner was clicked while the window was closed (macOS): the new window asks for it. */
let notificationToOpen: string | null = null

function openNotification(id: string) {
  if (!appWindow() || !manager) {
    notificationToOpen = id
    if (!appWindow()) void createWindow()
    return
  }
  void showWindow()
  events.system.command({ command: { type: 'open-notification', id } })
}

/**
 * The app window's renderer: the only sender contract calls are answered for. The window with no parent: an extension's
 * popup (main/extensions in the browsers feature) is a window of its own, a child of the app's.
 */
function appContents() {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.getParentWindow())
  return win ? win.webContents : null
}

/** The app window, for the dialogs main opens over it. */
function appWindow() {
  const contents = appContents()
  return contents ? BrowserWindow.fromWebContents(contents) : null
}

/** An open dialog over the app window (the paths picked, none when cancelled), or a save one (the path, or null). */
async function askPath(kind: 'open', options: OpenDialogOptions): Promise<string[]>
async function askPath(kind: 'save', options: SaveDialogOptions): Promise<string | null>
async function askPath(kind: 'open' | 'save', options: OpenDialogOptions | SaveDialogOptions): Promise<string[] | string | null> {
  const win = appWindow()
  if (kind === 'save') {
    const save = options as SaveDialogOptions
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, save) : await dialog.showSaveDialog(save)
    return canceled || !filePath ? null : filePath
  }
  const open = options as OpenDialogOptions
  const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, open) : await dialog.showOpenDialog(open)
  return canceled ? [] : filePaths
}

/** A captured picture's PNG bytes; null when it came back empty (a page not painted yet). */
const pngOrNull = (image: NativeImage): Uint8Array | null => (image.isEmpty() ? null : image.toPNG())

/** Main's side of the contracts in CONTRACTS (shared/contracts.ts). */
const contracts = contractServer(appContents)

/** The contracts' events, on `app:event` through the session manager like every other event (ADR 0003). */
const sendEvent: EventSender = (event) => manager?.emit(event)
const events = {
  system: emitter(CONTRACTS.system, sendEvent),
  agents: emitter(CONTRACTS.agents, sendEvent),
  settings: emitter(CONTRACTS.settings, sendEvent),
  projects: emitter(CONTRACTS.projects, sendEvent),
  updates: emitter(CONTRACTS.updates, sendEvent),
  terminal: emitter(CONTRACTS.terminal, sendEvent),
  notifications: emitter(CONTRACTS.notifications, sendEvent),
  routines: emitter(CONTRACTS.routines, sendEvent),
  apps: emitter(CONTRACTS.apps, sendEvent),
  interactiveResults: emitter(CONTRACTS.interactiveResults, sendEvent),
  vqaImport: emitter(CONTRACTS.vqaImport, sendEvent),
  tracing: emitter(CONTRACTS.tracing, sendEvent),
  chatgptSkills: emitter(CONTRACTS.chatgptSkills, sendEvent),
  dictation: emitter(CONTRACTS.dictation, sendEvent),
  chromeImport: emitter(CONTRACTS.chromeImport, sendEvent)
}

/** The Chromium browsers' profiles; `RENSHI_CHROME_ROOT` (never packaged): one fake user data folder read as Chrome's (`pnpm try` checks). */
const chromeReader: ChromeReader = createChromeReader({ testRoot: devChromeRoot(app.isPackaged) })

/** Import from Chrome (features/browsers/main/chrome-import): one for the app's life, its runs outliving a window. */
let chromeImports: ChromeImports | null = null
function appChromeImports(): ChromeImports {
  chromeImports ??= new ChromeImports({
    reader: chromeReader,
    settings: () => getSettings(),
    apply: (action) => applySettingsAction(action).settings,
    cookies: identityCookies,
    importVisits,
    forget: async (identity) => {
      dropHistory(identity)
      await clearPartition(identityPartition(identity))
    },
    installer: appExtensionInstaller,
    progress: (progress) => events.chromeImport.progress({ progress }),
    track,
    windows: isWindows
  })
  return chromeImports
}

/** The window's session manager, for the features configured before it exists. */
const sessions = () => {
  if (!manager) throw new Error('The window is closed.')
  return manager
}

// The apps (features/apps): their settings, keychain, the sessions' artifacts and the window through this.
configureApps({
  settings: getSettings,
  apply: (action) => applySettingsAction(action),
  agentEnv: () => agentEnv('', undefined, undefined),
  secretVariables: () => {
    const settings = getSettings()
    return [...settings.env, ...Object.values(settings.projects).flatMap((p) => [...(p.env ?? []), ...(p.environments ?? []).flatMap((e) => e.env ?? [])])]
      .filter((v) => v.secret !== false)
      .map(({ key, value }) => ({ key, value }))
  },
  secrets: appSecrets,
  projects: () => listProjects(),
  // Apps' sessions belong to a project (`ServerSession.project` is its path): No-project ones are left out.
  sessions: () => (manager?.list() ?? []).filter((s) => !isNoProject(s.project)).map(({ id, title, project, cwd }) => ({ id, title, project, folder: cwd })),
  session: (id) => {
    if (manager?.drafts.has(id)) return 'draft'
    const session = manager?.find(id)
    if (!session) return undefined
    return {
      info: async () => {
        const { meta } = session
        const branch = checkedOut(meta.cwd) ?? (await nodeGit.status(meta.cwd).catch(() => null))?.branch
        return sessionInfo(meta, getSettings().projects[meta.project], branch ?? undefined)
      },
      folder: session.meta.cwd,
      jobs: session.jobs,
      marks: session.marks,
      oldTestBatches: (output) => session.tests.kept(output)
    }
  },
  artifactFolder: (sessionId, artifactId) => sessions().session(sessionId).agentArtifacts.store.folderOf(artifactId),
  folderArtifacts: (sessionId) => manager?.find(sessionId)?.agentArtifacts.store.list.filter((a) => a.type === 'folder').map((a) => a.id) ?? [],
  skills: () => ({ ...getSettings(), chatgptSkills: chatgptSkills.skills() }),
  importArtifact: (sessionId, from, name, title) => sessions().session(sessionId).agentArtifacts.importFolder(from, name, title),
  contextFolder: (sessionId) => sessions().contextFolder(sessionId),
  sessionFolders(sessionId, make) {
    const session = sessions().find(sessionId)
    if (!session) return undefined
    return { folder: session.meta.cwd, files: make ? ensureFilesDir(session.filesDir) : session.filesDir }
  },
  showInFolder: (path) => shell.showItemInFolder(path),
  dataChanged: (key) => events.apps.data({ key }),
  changed: () => events.apps.changed({}),
  openPages: (request) => events.apps.openPages(request),
  connectorUsed: (call) => events.apps.connectorUsed(call),
  previewLook: (change) => events.apps.previewLook(change),
  ownPorts: () => [manager?.tools.port, manager?.playwright.cdpPort].filter((port): port is number => !!port),
  cleanError: (text, known) => cleanError(text, known),
  capture: (rect) => captureWindow(appWindow(), rect),
  // The writing help of apps with `write` (SDK 1.6): one quiet turn of Claude Code or Copilot.
  write: (request, options) => writeText(request, options),
  writeText: (event) => events.apps.writeText(event)
})

/** The Terminal drawer's shells (features/terminal), all closed at quit. */
const terminals = new TerminalManager(nodePty, events.terminal)

/** The first launch after the rename (features/vqa-import): the keys vQA saved, its keychain item, the old app. */
const vqaImport = createVqaImport(
  vqaImportHost({
    stores: { agents: agentSecrets, apps: appSecrets },
    inUse: { agents: secretInUse, apps: appKeyInUse },
    onInUseChange: (listener) => void onSettingsChange(listener),
    agentName: (id) => (Object.hasOwn(AGENT_NAMES, id) ? AGENT_NAMES[id as ProviderId] : undefined),
    holderName: (id) => getSettings().apps.find((a) => a.id === id)?.name ?? 'An app',
    changed: (keys) => events.vqaImport.changed({ keys }),
    track
  })
)

/** The ChatGPT account's skills (features/skills), read with Codex's own ChatGPT sign-in, given to every chat with a profile. */
const chatgptSkills = createChatgptSkills({
  signIn: codexChatgptSignIn,
  refreshSignIn: refreshCodexSignIn,
  fetch: (url, init) => fetch(url, init),
  folder: join(app.getPath('userData'), 'chatgpt-skills'),
  now: Date.now,
  changed: (view) => events.chatgptSkills.changed(view),
  track
})
setChatgptSkills(chatgptSkills)

/** The user's own traces (features/tracing): off until they turn it on in Settings → Tracing. */
const tracing = createTracing({
  settings: getSettings,
  onSettingsChange: (listener) => onSettingsChange(listener),
  secrets: tracingSecrets,
  appVersion: app.getVersion(),
  changed: (state) => events.tracing.changed({ state }),
  // The agents' keys never reach a trace, even when a tool's output quotes one.
  heldKeys: () => agentSecrets.ids().flatMap((id) => agentSecrets.get(id) ?? [])
})
// What is ready leaves before Renshi quits, 2 s at most, once the quit is settled (will-quit: after the unsaved files).
const tracesOnQuit = quitFlush(tracing, () => app.quit())
app.on('will-quit', (event) => tracesOnQuit.willQuit(event))

/** Dictation into the message box (features/dictation): the models in the data folder, Apple Speech, the one dictation running. */
const speechModels = createModelStore({ dir: join(app.getPath('userData'), 'speech', 'models') })
const dictation = createDictation({
  settings: () => getSettings().dictation,
  onSettingsChange: (listener) => onSettingsChange(listener),
  store: speechModels,
  local: createLocalEngine({ store: speechModels, mainDir: import.meta.dirname }),
  apple: createAppleEngine({ resourcesPath: process.resourcesPath, appPath: app.getAppPath(), packaged: app.isPackaged }),
  changed: (state) => events.dictation.changed({ state }),
  partial: (id, text) => events.dictation.partial({ id, text }),
  log: (message) => appLog.error('main', message)
})
app.on('will-quit', () => dictation.dispose())

/** The app's own updates (features/updates): started once the app is ready. */
const updates = updateAvailability({
  packaged: app.isPackaged,
  // Temporary: no self-update on macOS until the mac build is signed (see updateAvailability).
  mac: isMac,
  linux: isLinux,
  appImage: Boolean(process.env.APPIMAGE),
  deb: isLinux && installedFromDeb(process.resourcesPath)
})
const updater = createUpdater({
  version: app.getVersion(),
  availability: updates,
  source: () => electronUpdateSource({ deb: updates === 'password' }),
  changed: (update) => events.updates.changed({ update }),
  track,
  mayQuit,
  flush: () => Promise.all([flushTelemetry(), tracesOnQuit.beforeUpdate()]),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  setInterval: (fn, ms) => setInterval(fn, ms)
})

/** What the installed apps report (features/notifications): started once the window is up. */
const notifications = createNotificationCenter({
  file: () => join(app.getPath('userData'), 'notifications.json'),
  sources: appNotificationSources,
  settings: getSettings,
  onSettingsChange: (listener) => onSettingsChange(listener),
  focused: () => !!BrowserWindow.getFocusedWindow(),
  playSound,
  changed: (state) => events.notifications.changed({ state }),
  open: openNotification,
  ...electronNotifications
})
/**
 * What the apps being built report, for their Notifications tab: lists in memory, never on the Notifications screen,
 * no banner but Show as banner (its click opens the tab), each preview's own Alerts switches.
 */
const previewNotifications = createNotificationCenter({
  preview: true,
  sources: previewNotificationSources,
  settings: () => ({ notifications: { apps: previewAlertSettings(), views: [] }, notificationSound: getSettings().notificationSound }),
  onSettingsChange: (listener) => {
    onSettingsChange(listener)
    onPreviewSourcesChange(listener)
  },
  focused: () => !!BrowserWindow.getFocusedWindow(),
  playSound,
  changed: (state) => events.notifications.previewChanged({ state }),
  open: (id) => {
    void showWindow()
    events.notifications.previewOpened({ id })
  },
  ...electronNotifications
})
setPreviewNotificationCheck((id) => previewNotifications.tryCheck(id))
// An app's server.ts gets its installation's `notifications`, a preview's the previews' center's.
setServerNotifications((from) =>
  from?.kind === 'artifact' ? previewNotifications.serverNotifications(appKey(from)) : notifications.serverNotifications(from?.installationId)
)

/** The routines (features/routines): started before the window, which asks for them as it loads. */
const routines = createRoutineCenter(
  routinesHost({
    file: () => join(app.getPath('userData'), 'routines.json'),
    manager: () => manager,
    focused: () => !!BrowserWindow.getFocusedWindow(),
    settings: getSettings,
    project: getProject,
    playSound,
    banner(title, body, sessionId) {
      if (!Notification.isSupported()) return
      const banner = new Notification({ title, body })
      banner.on('click', () => {
        void showWindow().then(() => {
          if (sessionId && manager?.has(sessionId)) events.system.command({ command: { type: 'open-session', sessionId } })
        })
      })
      banner.show()
    },
    onResume: electronNotifications.onResume,
    changed: (state) => {
      events.routines.changed({ state })
      tray.sync()
    },
    track
  })
)

/** Windows and Linux: Renshi's icon while it runs for the routines, or without its window. macOS has the Dock. */
const tray = createTray({
  wanted: () => !isMac && (windowKept || (getSettings().keepRunning && routines.waiting())),
  icon: appIcon,
  open: () => void showWindow(),
  quit: () => app.quit()
})

/** Every contract implemented exactly once: a development build stops, a packaged one logs it. */
function checkContracts() {
  const problems = contracts.problems(CONTRACTS)
  if (problems.length === 0) return
  if (!app.isPackaged) throw new Error(`IPC contracts:\n${problems.join('\n')}`)
  console.error('IPC contracts:', problems.join(' '))
}

function registerIpc() {
  contracts.implement(
    CONTRACTS.attachables,
    attachablesHandlers({
      ledgerOf: (id) => sessions().sessionOrDraft(id).attachables,
      ledgerOfChat: (chatId) => sessions().chatSession(chatId).attachables,
      releaseClipboards: () => sessions().releaseClipboards(),
      reveal: (attachable) => shell.showItemInFolder(attachableMainFile(attachable))
    })
  )
  contracts.implement(
    CONTRACTS.system,
    systemHandlers({
      providers: () => providerStatuses(true),
      checks: createSystemChecks(computerChecks(providerStatuses)),
      async pick(kind) {
        const options: OpenDialogOptions =
          kind === 'file'
            ? { properties: ['openFile'], defaultPath: '/usr/local/bin' }
            : { properties: ['openDirectory', 'createDirectory'] }
        return (await askPath('open', options))[0] ?? null
      },
      isImage: (png) => !nativeImage.createFromBuffer(Buffer.from(png)).isEmpty(),
      writeImage: (png) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(png)], { type: 'image/png' }) })]),
      readClipboardText: () => clipboard.readText(),
      openExternal: (url) => shell.openExternal(url),
      appPage: appContents,
      setFindAvailable: (available) => manager?.setFindAvailable(available),
      setSaveAvailable: (available) => manager?.setSaveAvailable(available),
      setEditorKeys: (keys) => manager?.setEditorKeys(keys),
      leaving: () => leaving,
      track,
      telemetry: telemetryScope,
      logError: (message) => appLog.error('renderer', message)
    })
  )
  contracts.implement(CONTRACTS.agents, agentsHandlers())
  contracts.implement(
    CONTRACTS.sessions,
    sessionsHandlers({
      manager: sessions,
      openPath: (path) => shell.openPath(path),
      telemetryProfile,
      track
    })
  )
  contracts.implement(
    CONTRACTS.chats,
    chatsHandlers({ manager: sessions, telemetryProfile, track })
  )
  /** Adds a project; a new one starts without the apps shown in "All projects" (`app.views.pin`). */
  async function pinningViews(add: () => Promise<Project>): Promise<Project> {
    const before = listProjects().map((p) => p.path)
    const project = await add()
    if (!before.includes(project.path)) {
      try {
        applySettingsAction({ type: 'app.views.pin', projects: before })
      } catch (err) {
        console.warn('Could not keep the apps to the projects there before:', err)
      }
    }
    return project
  }
  contracts.implement(
    CONTRACTS.projects,
    projectsHandlers({
      list: () => sessions().projects(),
      add: (path) => pinningViews(() => addProject(path)),
      clone: (repo, parentDir) => pinningViews(() => cloneProject(repo, parentDir)),
      async remove(path) {
        await sessions().removeProject(path)
        routines.forgetProject(path)
      },
      project: getProject,
      openPath: (path) => shell.openPath(path),
      git: {
        defaultBase,
        checkedOut,
        hasCommits,
        branches: listBranches,
        branchList: (path) =>
          branchList(
            path,
            sessions()
              .list()
              .filter((meta) => meta.worktree && meta.project === path)
          ),
        fetchBranches: refreshBranches
      },
      githubRepos,
      githubUser: () => githubUser(true),
      signInGithub: async () => runInTerminal(shellInvocation((await findOnPath('gh')) ?? 'gh', ['auth', 'login'])),
      track
    })
  )
  contracts.implement(
    CONTRACTS.settings,
    settingsHandlers({
      get: getSettings,
      apply: applySettingsAction,
      reset: resetSettings,
      playSound,
      paths: () => ({
        data: app.getPath('userData'),
        settings: settingsFile(),
        workspaces: workspacesDir(),
        repos: reposDir(),
        downloads: app.getPath('downloads')
      }),
      home: homedir(),
      copilotHome: () => agentEnv('', undefined, undefined).COPILOT_HOME ?? '',
      ensureSettingsFile,
      exists: existsSync,
      openPath: (path) => shell.openPath(path),
      signInAgent: signIn,
      installAgent,
      setSecret: setConnectionSecret,
      invalidateProviderStatus,
      installCommand: (tool) => (tool === 'git' ? installCommand('git') : ghInstallHint()),
      runInTerminal,
      track
    })
  )
  contracts.implement(
    CONTRACTS.downloads,
    downloadsHandlers({
      downloads: (id) => sessions().sessionOrDraft(id).downloads,
      openPath: (path) => shell.openPath(path),
      readText: readFileContent,
      fileManager: fileManagerName()
    })
  )
  contracts.implement(CONTRACTS.updates, updatesHandlers(updater))
  contracts.implement(
    CONTRACTS.interactiveResults,
    resultsHandlers({
      chat: (chatId) => {
        const chat = sessions().chat(chatId)
        return {
          sessionId: chat.session.id,
          results: chat.results,
          send: (callId, text) => chat.sendFromPage(callId, text),
          context: (callId, text) => chat.pageContext(callId, text)
        }
      },
      pages: resultPages
    })
  )
  contracts.implement(CONTRACTS.tracing, tracingHandlers(tracing))
  contracts.implement(CONTRACTS.dictation, dictationHandlers(dictation, microphone))
  contracts.implement(CONTRACTS.chatgptSkills, chatgptSkillsHandlers(chatgptSkills))
  contracts.implement(CONTRACTS.vqaImport, vqaImportHandlers(vqaImport))
  contracts.implement(CONTRACTS.chromeImport, chromeImportHandlers(appChromeImports))
  contracts.implement(
    CONTRACTS.notifications,
    notificationsHandlers(notifications, previewNotifications, () => {
      const id = notificationToOpen
      notificationToOpen = null
      return id
    })
  )
  contracts.implement(CONTRACTS.routines, routinesHandlers(routines))
  contracts.implement(
    CONTRACTS.uploads,
    uploadsHandlers({
      uploads: (id) => sessions().sessionOrDraft(id).uploads,
      chatUploads: (chatId) => sessions().chatSession(chatId).uploads,
      clipboardPaths: clipboardFilePaths,
      pick: () => askPath('open', { title: 'Attach files', buttonLabel: 'Attach', properties: ['openFile', 'openDirectory', 'multiSelections'] }),
      async screenshot(chatId) {
        const chat = sessions().chat(chatId)
        if (!chat.hasBrowser) throw new Error('This chat runs without a profile and has no browser.')
        // The page the user sees, else the chat's current one; never a browser opened for it (it would be blank).
        const page = sessions().browsers.shownIn(chat.session.id)?.tabsIfOpen?.active ?? chat.browsers.currentPage()
        if (!page) throw new Error('No page to take: show a browser first.')
        return Buffer.from(await page.screenshot(90), 'base64')
      },
      saveAs: (name) => askPath('save', { defaultPath: join(app.getPath('downloads'), name) }),
      openPath: (path) => shell.openPath(path),
      showInFolder: (path) => shell.showItemInFolder(path),
      readText: readFileContent,
      fileManager: fileManagerName(),
      track
    })
  )
  contracts.implement(
    CONTRACTS.apps,
    appsHandlers({
      pendingKeys: (requestId) => sessions().pendingAppKeys(requestId),
      sessionApps: (chatId) => sessions().chatSession(chatId).apps,
      track,
      attachFile: async (chatId, file) => {
        const [id] = await sessions().chatSession(chatId).uploads.add(chatId, [file])
        return id
      },
      sendOwn: (chatId, parts) => sessions().chat(chatId).sendOwn(parts)
    })
  )
  contracts.implement(
    CONTRACTS.tests,
    testsHandlers({
      tests: (id) => sessions().session(id).tests,
      chatTests: (chatId) => sessions().chatSession(chatId).tests,
      showInFolder: (path) => shell.showItemInFolder(path),
      track
    })
  )
  contracts.implement(
    CONTRACTS.findings,
    findingsHandlers({
      session(id) {
        const session = sessions().session(id)
        return { findings: session.findings, project: session.meta.project }
      },
      saveAs: (name) => askPath('save', { title: 'Export test report', defaultPath: name, filters: [{ name: 'Markdown', extensions: ['md'] }] }),
      writeFile: (path, content) => writeFileSync(path, content),
      showInFolder: (path) => shell.showItemInFolder(path),
      track
    })
  )
  contracts.implement(
    CONTRACTS.feedback,
    feedbackHandlers({
      capture: {
        window() {
          const win = appWindow()
          if (!win) return null
          const [width, height] = win.getContentSize()
          return { capture: async () => pngOrNull(await win.webContents.capturePage()), size: { width, height } }
        },
        visibleViews: () =>
          (manager?.browsers.views.visibleViews() ?? []).map((view) => ({
            capture: async () => pngOrNull(await view.webContents.capturePage()),
            bounds: view.getBounds()
          }))
      },
      diagnostics: {
        appVersion: app.getVersion(),
        os: () => `${osName()} ${process.getSystemVersion()}`,
        arch: process.arch,
        locale: () => app.getLocale(),
        agents: async () => (await providerStatuses()).map((p) => ({ name: AGENT_NAMES[p.id], installed: p.installed, version: p.version })),
        errors: () => appLog.recentErrors(),
        log: () => appLog.recentLines()
      },
      recording: {
        access: screenAccess,
        ask: askScreenAccess,
        grantedOnRelaunch: screenRecordingAllowedNow,
        openSettings: openScreenRecordingSettings,
        relaunch: async () => {
          // Asked first: a relaunch that was set up would come with a later quit.
          if (!(await mayQuit())) return
          // Opened at login or not: the window comes back.
          app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== AT_LOGIN) })
          app.quit()
        },
        arm: () => windowRecording.arm()
      },
      keptDraftFile: join(app.getPath('userData'), 'feedback-draft.bin'),
      chatItems: (chatId) => sessions().chat(chatId).items,
      chatAgent: (chatId) => {
        const { provider, model } = sessions().chat(chatId).meta
        return { agent: AGENT_NAMES[provider], model }
      },
      attachmentTitle: attachableTitle,
      chatMarkdown: (items) => conversationLines(items, { user: 'User', agent: 'Agent' }).join('\n'),
      redact: (text) => redactPaths(text, redactRoots()),
      send: sendFeedback,
      track
    })
  )
  contracts.implement(
    CONTRACTS.openIn,
    openInHandlers({
      apps: openInApps,
      open: openIn,
      cwd: (id) => sessions().sessionOrDraft(id).meta.cwd,
      preferred: () => getSettings().openInApp,
      remember: (appId) => applySettingsAction({ type: 'preference', key: 'openInApp', value: appId })
    })
  )
  contracts.implement(
    CONTRACTS.links,
    linksHandlers({ browsers: webBrowsers, defaultBrowser: defaultBrowserName, openUrlIn, favicon })
  )
  contracts.implement(CONTRACTS.notes, notesHandlers({ store: notesFiles, target: (id) => sessions().notesTarget(id) }))
  contracts.implement(
    CONTRACTS.projectFiles,
    projectFilesHandlers({
      files: (id) => sessions().sessionOrDraft(id).projectFiles,
      chatFiles: (chatId) => sessions().chatSession(chatId).projectFiles,
      openPath: (path) => shell.openPath(path),
      fileManager: fileManagerName(),
      showInFolder: (path) => shell.showItemInFolder(path),
      trash: (path) => shell.trashItem(path),
      writeClipboardFiles,
      webGet,
      captureTarget: (chatId) => sessions().captureTarget(chatId),
      track
    })
  )
  contracts.implement(
    CONTRACTS.quotes,
    quotesHandlers({
      chatQuotes: (chatId) => sessions().chatSession(chatId).quotes,
      added: (source) => track('quote_added', { source })
    })
  )
  contracts.implement(
    CONTRACTS.codexPlugins,
    codexPluginsHandlers({
      chat(chatId) {
        const chat = sessions().chat(chatId)
        return { provider: chat.meta.provider, env: chat.env() }
      },
      refs: (chatId) => sessions().chatSession(chatId).pluginRefs
    })
  )
  contracts.implement(
    CONTRACTS.mcpServers,
    mcpServersHandlers({
      chatServers: (chatId) => sessions().chat(chatId).mcp,
      opener: {
        url: (url) => shell.openExternal(url),
        // No editor for it: its folder, with the file selected.
        file: async (path) => void ((await shell.openPath(path)) && shell.showItemInFolder(path))
      }
    })
  )
  contracts.implement(
    CONTRACTS.changes,
    changesHandlers({
      folder(id) {
        const { meta } = sessions().session(id)
        return { cwd: meta.cwd, base: meta.worktree?.base, target: meta.targetBranch }
      },
      setTargetBranch: (id, branch) => sessions().session(id).setTargetBranch(branch),
      git: nodeGit,
      pullRequestSeen: (id, state) => sessions().find(id)?.pullRequestSeen(state),
      branchSeen: (id) => {
        const session = sessions().find(id)
        session?.syncCheckedOut()
        // A folder that became a repository: what needs one comes to its sessions.
        if (session && !session.meta.worktree) void noticeRepository(session.meta.project).catch(() => {})
      },
      pullRequestMerged: (id) => void sessions().find(id)?.readPullRequest()
    })
  )
  contracts.implement(
    CONTRACTS.terminal,
    terminalHandlers({
      terminals,
      place(id) {
        const meta = manager?.list().find((s) => s.id === id)
        if (!meta) throw new Error('This session no longer exists.')
        return { cwd: meta.cwd, env: agentEnv(meta.project, meta.environment?.id, meta.cwd) }
      }
    })
  )
  app.on('will-quit', () => terminals.closeAll())
  app.on('will-quit', endPrograms)
  contracts.implement(
    CONTRACTS.browsers,
    browsersHandlers({
      sessionBrowsers: (sessionId) => sessions().sessionOrDraft(sessionId).browsers,
      find: (id) => {
        const session = manager?.browserSession(id)
        const browser = session?.browsers.get(id)
        return session && browser ? { browser, session: session.browsers } : undefined
      },
      show: (id) => manager?.browsers.show(id),
      setBounds: (rect) => manager?.browsers.views.setBounds(rect),
      setDevtoolsBounds: (rect) => manager?.browsers.views.setDevtoolsBounds(rect),
      setHidden: (hidden) => manager?.browsers.views.setHidden(hidden),
      setFullScreen: (on) => manager?.browsers.setFullScreen(on),
      snapshot: async (browser, target) => (manager ? manager.browsers.views.snapshot(browser?.tabsIfOpen, target) : null),
      clearIdentity: (id) => sessions().browsers.clearIdentity(id),
      track
    })
  )
  contracts.implement(
    CONTRACTS.browserExtensions,
    browserExtensionsHandlers({
      extensions: () => manager?.browsers.extensions ?? null,
      browser: (id) => manager?.browserSession(id)?.browsers.get(id)
    })
  )
  contracts.implement(
    CONTRACTS.captures,
    capturesHandlers({
      browserCaptures: (id) => manager?.browserSession(id)?.captures,
      chatCaptures: (chatId) => sessions().chatSession(chatId).captures,
      focusWindow: () => appContents()?.focus(),
      captureTarget: (chatId) => sessions().captureTarget(chatId),
      track
    })
  )
  contracts.implement(
    CONTRACTS.agentArtifacts,
    agentArtifactsHandlers({
      artifacts: (id) => sessions().session(id).agentArtifacts,
      chatArtifacts: (chatId) => sessions().chatSession(chatId).agentArtifacts,
      openPath: (path) => shell.openPath(path),
      fileManager: fileManagerName(),
      showInFolder: (path) => shell.showItemInFolder(path),
      webGet,
      captureTarget: (chatId) => sessions().captureTarget(chatId),
      track
    })
  )
}

// A second launch on Windows or Linux exited in shell/app-identity.ts: the running one brings its window forward.
app.on('second-instance', (_event, argv) => {
  // Not for the computer opening it at login when it runs already.
  if (appWindow() && !argv.includes(AT_LOGIN)) void showWindow()
})
// Must match the installer shortcut's id (electron-builder appId) for notifications and taskbar grouping.
if (isWindows) app.setAppUserModelId('work.renshi.app')
// Every page, popup and service worker, in every partition, sees plain Chrome (Teams sends `Electron/` to a 404).
app.userAgentFallback = chromeUserAgent(app.userAgentFallback, app.getName())

app.whenReady().then(async () => {
  if (!primaryInstance || quitIfLegacyAppOpen()) return
  setHistoryRoot(join(app.getPath('userData'), 'browser-history'))
  void adoptUserPath()
  // The packaged app's icon comes from its bundle; `pnpm dev` runs Electron's own.
  if (!app.isPackaged) app.dock?.setIcon(appIcon)
  // The saved model lists, before anything asks; the agents are asked once their statuses are known.
  startAgentCatalogs(CATALOG_PROBES)
  startCodexWorkspaces()
  onCodexSignIn(() => chatgptSkills.check())
  registerIpc()
  checkContracts()
  try {
    recoverApps()
    noteAppSkills()
  } catch (err) {
    console.warn('Apps:', err)
  }
  startUpdateChecks()
  track('app_opened')
  updater.start()
  // Off the launch path: walks each project's folders.
  setTimeout(detectAllProjectTests, 2000)
  // Off the launch path; the first link card then lists the browsers at once.
  setTimeout(warmUpBrowsers, 5000)
  // Every change (a screen, the agent's tools, main itself) reaches the renderer.
  onSettingsChange((settings) => events.settings.changed({ settings }))
  onSettingsChange(pushServerLists)
  onProjectsChange((projects) => events.projects.changed({ projects }))
  onHistoryChange(() => manager?.events.browsers.history({}))
  // The development-only UI feedback widget (screenshots, saved batches, Linear). The constant
  // condition drops the module from production builds.
  if (import.meta.env.DEV && !app.isPackaged) (await import('../features/dev-feedback/main')).registerDevFeedbackIpc(secretStore('dev-feedback-secrets.json'))
  const serveArtifact = (request: Request) => {
    switch (new URL(request.url).host) {
      case 'project':
        return serveSessionFile(request, (id, file) => sessions().sessionOrDraft(id).projectFiles.servedFile(file))
      case 'tool':
        return serveSessionFile(request, (id, file) => sessions().session(id).toolImages.servedFile(file))
      case 'app-tool':
        // A file an app's tool showed on a chat's row: app-tool/<session>/<chat>/<item>/<its place in the row>.
        return serveSessionFile(request, (id, place) => {
          const [chatId, itemId, index] = place.split('/')
          const item = [...sessions().session(id).chats.values()].find((c) => c.meta.id === chatId)?.items.find((i) => i.id === itemId)
          if (item?.kind !== 'tool' || !item.app) throw new Error('No such row.')
          return appToolFile(id, item.app, Number(index))
        })
      default:
        return serveArtifactFile(request, (id, artifactId, host) =>
          host === 'agent' ? { dir: sessions().session(id).agentArtifacts.store.folderOf(artifactId) } : sessions().sessionOrDraft(id).attachables.require(artifactId)
        )
    }
  }
  protocol.handle(ARTIFACT_SCHEME, serveArtifact)
  protocol.handle(LEGACY_ARTIFACT_SCHEME, serveArtifact)
  serveAppFrames()
  serveResultPages(resultPages)
  const chatArrows = createChatArrows({
    ours: () => appContents() ?? undefined,
    send: (command) => events.system.command({ command })
  })
  if (IS_MAC) app.on('web-contents-created', (_e, contents) => contents.on('before-input-event', (_event, input) => chatArrows.input(contents, input)))
  // The dictate key's press and release, wherever the keyboard is (hold-to-talk needs the release: features/dictation).
  // Only heard, never prevented: Chromium drops the release of a key whose press was kept from the page.
  const dictationKeys = createDictationKeys({ keys: SHORTCUTS.dictate.keys, mac: IS_MAC, send: (command) => events.system.command({ command }) })
  app.on('web-contents-created', (_e, contents) => contents.on('before-input-event', (_event, input) => void dictationKeys.input(input)))
  app.on('browser-window-blur', () => dictationKeys.blur())
  installMenu(
    (command) => {
      // Find puts the caret in its field: the keyboard may be in the page, a native view the renderer cannot take it from.
      // (Only when it is elsewhere: focusing the window again puts the caret back where it was, after the field asked for.)
      const ours = appContents()
      const focused = webContents.getFocusedWebContents()
      const inPage = !!ours && !!focused && focused !== ours
      // The Dictate item's key equivalent (macOS registers it anyway) after the key itself: keys.ts sent that one.
      if (command.type === 'dictate' && dictationKeys.justPressed()) return
      // ⌘← / ⌘→ in a page, or in a frame of the window (an app's view).
      if (command.type === 'cycle-chat' && command.arrow && chatArrows.menu(command.offset, focused)) return
      // The focused page's selection, read here: the page has the keyboard. Nothing without one (or while its agent acts).
      if (command.type === 'add-selection-to-chat') return void manager?.browsers.addFocusedSelection()
      // The palette's field takes the caret as Find's does, and opens on the page's commands.
      if ((command.type === 'find' || command.type === 'find-step' || command.type === 'palette') && ours && !ours.isFocused()) ours.focus()
      events.system.command({ command: command.type === 'palette' && inPage ? { type: 'palette', page: true } : command })
    },
    (direction) => {
      if (!manager?.browsers.zoomFocused(direction)) events.system.command({ command: { type: 'zoom', direction } })
    },
    (action) => {
      // A page, its DevTools or the app's own DevTools: their undo, as the role did. The app window asks the
      // renderer first, which hands it to the find row, an editor, or back here (edit:history).
      const focused = webContents.getFocusedWebContents()
      const ours = appContents()
      if (focused && focused !== ours) return void (action === 'undo' ? focused.undo() : focused.redo())
      events.system.command({ command: { type: 'edit-history', action } })
    },
    // Send feedback goes to Sentry: no Help menu in a build without it (pnpm dev, forks).
    { feedback: sentryOn() }
  )
  followLoginSetting({ packaged: app.isPackaged, on: () => getSettings().openAtLogin, onChange: onSettingsChange })
  onSettingsChange(() => tray.sync())
  routines.start()
  app.on('will-quit', () => routines.stop())
  await createWindow({ hidden: getSettings().openAtLogin && openedAtLogin(process.argv) })
  void installPreinstalledApps(() => usedBefore(sessions())).catch((err) => console.warn('Preinstalled apps:', err))
  // Before the launch dialog: it reads notifications.json, which the dialog names too when it is unreadable.
  notifications.start()
  previewNotifications.start()
  tray.sync()
  const win = appWindow()
  // A dialog over a hidden window would be seen by nobody.
  if (win && !win.isVisible()) win.once('show', () => tellUnreadableFiles(win))
  else tellUnreadableFiles(win ?? undefined)
  app.on('activate', () => {
    // A click in the Dock, the window closed or only hidden.
    if (!appWindow()?.isVisible()) void showWindow()
  })
}).catch((err: unknown) => {
  console.error('Renshi could not start:', err)
  reportError(err)
  // A later step failed (the window works): quitting would be worse than the error.
  if (BrowserWindow.getAllWindows().length) return
  dialog.showErrorBox('Renshi could not start', errorMessage(err))
  app.quit()
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
