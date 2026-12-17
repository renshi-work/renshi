/** The apps feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { configureApps, type AppsHost, type AppSecrets } from './host'
export { captureWindow, guardAppFrames } from './electron'
export { APP_FRAME_PRIVILEGES, APP_FRAME_SCHEME } from './frame-protocol'
export { appSessionFilesDir } from './files/page-files'
export { serveAppFrames } from './frames'
export { tellAppsSessionDeleted } from './apps'
export { pageClosed as appPageClosed } from './page-calls'
export { appsHandlers, type AppsHandlersHost } from './handlers'
export { appSettingsPatch } from './settings'
export { appSkills, hasPreviewSkills, noteAppSkills } from './skills'
export { appItemKind } from './kind'
export { SessionAppItems, type SessionAppItemsHost } from './session-items'
export { registerAppTools, type AppArtifacts, type AppToolsContext } from './tools'
export { APP_SETTING_TOOLS, appSettingLines, registerAppSettingTools } from './settings-tools'
export { installPreinstalledApps } from './preinstall'
export { builtInTestsReason, testingConfigOf } from './testing'
export { registerAppPageTools, type AppPageToolsContext } from './page-tools'
export { ChatApps, type ChatAppsHost } from './connector/chat-apps'
export { agentFileServers, chatApps, chatConnectors, noteClaudeServers, type ChatApp, type ChatConnector } from './connector/agent-connectors'
export { connectorRefusal, connectorServer, endSessionServers, refreshConnectors } from './connector/connector'
export { endPrograms } from './connector/program'
export { appToolFile } from './connector/own-source'
export { appPagesBriefing, connectorBriefing } from './briefing'
export { checkInstalledKeys } from './keys/keys'
export { appInProject, keyInUse as appKeyInUse } from './keys/holders'
export { recoverApps } from './sharing/folders'
export { startUpdateChecks } from './marketplace/marketplace'
export {
  appNotificationSources,
  onPreviewSourcesChange,
  previewAlertSettings,
  previewNotificationSources,
  setPreviewNotificationCheck
} from './notification-sources'
export { pushServerLists, setServerNotifications } from './server/server'
