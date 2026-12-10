import type { Project } from '../../../../shared/core/projects'
import { settingsForApps, type SettingsWithVariables } from '../../shared'
import type { LegacyApiEvent } from '../../shared/frame'

export type { LegacyApiEvent }

/**
 * `@renshi/app`'s deprecated `api` (SDK 1). In vQA 0.6.0 it was the app's own calls, all of them; an app's page ran in its
 * window, so that was every power of vQA (answering permission prompts, writing settings, terminals, any file). It keeps
 * every name it had, so an app that reads one still loads, but only reads of what the SDK already shows (projects,
 * sessions, the settings without secret values, git state of the user's projects) still answer. Every other member
 * rejects with "api.<name> is not available to apps", and says so in the page's report.
 */

/** Every member `api` had in vQA 0.6.0 (SDK 1), frozen: a name is never removed before SDK 2. `downloads` is an object. */
export const LEGACY_API_NAMES = [
  'homeDir', 'providers', 'systemChecks', 'listSessions', 'createSession', 'quickStartSession', 'reconfigureSession',
  'getSession', 'deleteSession', 'renameSession', 'configureChat', 'chatCommands', 'chatContext', 'renameChat',
  'createChat', 'closeChat', 'reopenChat', 'deleteChat', 'activateChat', 'getChat', 'getNotes', 'saveNotes',
  'setUnread', 'revealSession', 'listProjects', 'addProject', 'cloneRepo', 'removeProject', 'revealProject',
  'githubRepos', 'githubUser', 'defaultBase', 'checkedOutBranch', 'projectHasCommits', 'branches', 'activateSession',
  'sendMessage', 'interruptChat', 'respondPermission', 'answerQuestions', 'resumeQueue', 'sendQueuedNow',
  'removeQueued', 'editQueued', 'stopBackgroundTask', 'stopSubagent', 'searchFiles', 'attachFile', 'attachAppItem',
  'exportReport', 'openBrowser', 'closeBrowser', 'renameBrowser', 'clearIdentity', 'setBrowserDriver', 'showBrowser',
  'setFindAvailable', 'editHistory', 'setBrowserBounds', 'setBrowserHidden', 'setDevtoolsBounds', 'browserSnapshot',
  'browserDevtools', 'browserNewTab', 'browserCloseTab', 'browserSelectTab', 'browserNavigate', 'browserBack',
  'browserForward', 'browserReload', 'browserViewport', 'browserFind', 'browserZoom', 'browserPrint', 'historyPages',
  'historyVisits', 'historyDelete', 'identityHistoryCount', 'clearIdentityHistory', 'zoomApp', 'recordStart',
  'recordStop', 'onRecordingFrame', 'pickElement', 'cancelPick', 'saveAnnotation', 'screenshotStart',
  'screenshotFullPage', 'screenshotSave', 'screenshotCancel', 'screenshotUpdate', 'screenshotImport', 'copyImage',
  'attachArtifact', 'holdArtifacts', 'deleteArtifact', 'revealArtifact', 'artifactImage', 'addUploads',
  'clipboardFilePaths', 'clipboardText', 'pickUploads', 'screenshotPage', 'uploadText', 'openUpload', 'saveUpload',
  'revealUpload', 'uploadEntries', 'attachUploadPart', 'filePath', 'agentArtifactEntries', 'readAgentArtifactFile',
  'readAgentArtifactText', 'writeAgentArtifactText', 'renameAgentArtifact', 'deleteAgentArtifact',
  'revealAgentArtifact', 'markAgentArtifactSeen', 'agentArtifactVersions', 'readAgentArtifactVersion',
  'restoreAgentArtifactVersion', 'attachAgentArtifact', 'addArtifactComment', 'updateArtifactComment',
  'replyToArtifactComment', 'deleteArtifactComment', 'pickFolder', 'getSettings', 'applySettings', 'track',
  'resetSettings', 'playSound', 'openTarget', 'signIn', 'installAgent', 'installTool', 'signInGithub',
  'addUrlProject', 'setAgentSecret', 'pickFile', 'paths', 'onEvent', 'updateState', 'checkForUpdates',
  'installUpdate', 'gitStatus', 'fileDiff', 'commit', 'push', 'pullRequest', 'createPullRequest', 'mergePullRequest',
  'markPullRequestReady', 'listDir', 'readFile', 'openFile', 'openExternal', 'openInApps', 'openIn', 'webBrowsers',
  'defaultBrowser', 'openLinkIn', 'favicon', 'terminals', 'createTerminal', 'terminalOutput', 'terminalWrite',
  'terminalResize', 'closeTerminal', 'onTerminalData', 'onTerminalExit', 'detectTests', 'testCases', 'runTests',
  'stopTests', 'testBatchLog', 'openTrace', 'revealTestFile', 'attachTestCases', 'appBuild', 'notificationsState',
  'notificationToOpen', 'markNotifications', 'deleteNotifications', 'runNotificationAction', 'checkNotifications',
  'appFetch', 'appFetchDataUrl', 'appSql', 'appCall', 'appReport', 'installAppFiles', 'appInstallStatus',
  'createAppInstallation', 'editAppInSession', 'copyApp', 'uninstallApp', 'appManifest', 'appSourceManifest',
  'listApps', 'appRepositories', 'checkAppUpdates', 'findAppsAt', 'addAppRepository', 'removeAppRepository',
  'downloadApp', 'updateApp', 'appShareOwners', 'shareApp', 'appPublishDraft', 'publishApp', 'includePublishedApp',
  'checkAppKeys', 'changeAppKeys', 'answerAppKeys', 'removeAppView', 'refreshAppConnector', 'agentConnectors'
] as const

/** What the kept members read, given by the runtime (over core's clients). */
export interface LegacyApiHost {
  homeDir: string
  listProjects(): Promise<Project[]>
  listSessions(): Promise<unknown[]>
  getSettings(): Promise<SettingsWithVariables>
  gitStatus(sessionId: string): Promise<unknown>
  defaultBase(path: string, branch?: string): Promise<string | null>
  checkedOut(path: string): Promise<string | null>
  hasCommits(path: string): Promise<boolean>
  branches(path: string): Promise<string[]>
  /** The events above, as they happen. */
  on(cb: (e: LegacyApiEvent) => void): () => void
  /** A refused call: into the page's report. */
  refused(message: string): void
}

/** Said once per launch for each refused name. */
const warned = new Set<string>()

export function legacyApi(host: LegacyApiHost): Readonly<Record<string, unknown>> {
  const refusal =
    (name: string) =>
    (..._args: unknown[]): Promise<never> => {
      const message = `api.${name} is not available to apps. Use @renshi/app.`
      if (!warned.has(name)) {
        warned.add(name)
        console.warn(`@renshi/app: ${message}`)
      }
      host.refused(message)
      return Promise.reject(new Error(message))
    }
  /** Git reads run only in one of the user's projects: git in any folder may run that folder's hooks and config. */
  const inProject =
    <A extends unknown[], R>(name: string, read: (path: string, ...rest: A) => Promise<R>) =>
    async (path: string, ...rest: A): Promise<R> => {
      if (!(await host.listProjects()).some((p) => p.path === path)) throw new Error(`api.${name}: ${path} is not one of the user's projects.`)
      return read(path, ...rest)
    }
  const kept: Record<string, unknown> = {
    homeDir: host.homeDir,
    listProjects: () => host.listProjects(),
    listSessions: () => host.listSessions(),
    getSettings: async () => settingsForApps(await host.getSettings()),
    gitStatus: (sessionId: string) => host.gitStatus(sessionId),
    defaultBase: inProject('defaultBase', (path, branch?: string) => host.defaultBase(path, branch)),
    checkedOutBranch: inProject('checkedOutBranch', (path) => host.checkedOut(path)),
    projectHasCommits: inProject('projectHasCommits', (path) => host.hasCommits(path)),
    branches: inProject('branches', (path) => host.branches(path)),
    onEvent: (cb: (e: LegacyApiEvent) => void) =>
      host.on((e) => cb(e.type === 'settings' ? { type: 'settings', settings: settingsForApps(e.settings) } : e))
  }
  const api: Record<string, unknown> = Object.fromEntries(LEGACY_API_NAMES.map((name) => [name, kept[name] ?? refusal(name)]))
  api.downloads = Object.freeze({ cancel: refusal('downloads.cancel'), open: refusal('downloads.open'), text: refusal('downloads.text') })
  return Object.freeze(api)
}
