/** The apps feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */

// Registrations: the app-item Attachable kind, Settings → Apps, the views' workspace tabs, the Notifications screen's parts.
export { appItemRendererKind } from './items/kind'
export { appsSettingsGroup } from './settings'
export { itemHighlightSettingRow } from './item-highlight/settings-row'
export { appViewTabs } from './views/tab'
export { appPageTabs } from './pages/tab'
export { notificationsApps } from './notifications'

// What core hands the apps (App, main.tsx): Renshi's sessions, projects and actions, the chat on screen, `@renshi/app`'s api.
export { setViewActions, setViewProjects, setViewSessions } from './runtime/app-runtime'
export { appViewActions, setAppViewActions, setChatOnScreen, type AppOpenedFrom } from './views/app-views'
export { noteAppSession } from './host/frame-session'

// An app's page in a session's tab, the links that open one, the one on screen ("this one").
export { openAppPages, openTakenOverPage } from './pages/app-pages'
export { AppToolAnswer } from './connector/AppToolAnswer'
export { AppResult } from './connector/AppResult'
export { useAppLinks } from './pages/use-app-links'
export { useShownAppPage } from './pages/use-shown-app-page'

// The host and the views (App's screens, the sidebar, SessionView).
export { AppHost } from './host/AppHost'
export { useSpareAppFrames } from './host/spare-frames'
export { appEditHistory } from './host/frame-place'
export { appEditorKey } from './host/editor-keys'
export { AddAsViewButton } from './views/AddAsViewButton'
export { AppViewHost } from './views/AppViewHost'
export { AppViewMenuItems } from './views/AppViewMenuItems'
export { AppViewBarButton } from './views/AppViewBarButton'
export { MoveDraftDialog, type DraftMoveAsked } from './views/MoveDraftDialog'
export { openViewsLeaving, viewsLeave } from './views/draft-move'
export { AppLogo } from './AppLogo'
export { AppViewLogo } from './views/AppViewLogo'
export { APP_VIEW_DRAG_TYPE, movedViewOrder, placedViews, viewHistory, type ViewRowDrag } from './views/app-views'

// What the page on screen can do (`useCommands`): ⌘K's rows, its `?` sheet (App mounts it), Settings → Shortcuts.
export { pageOnScreen, runCommand as runAppCommand, showShortcuts as showAppShortcuts, usePlaceCommands, type AppPlace } from './commands/store'
export { AppShortcutsSheet } from './commands/AppShortcutsSheet'
export { AppKeysSettings } from './commands/AppKeysSettings'
export { ScreenContextChip } from './screen/ScreenContextChip'
export type { DeclaredCommand, DeclaredGroup } from '../shared/commands'

// Starting a session on an app's items, dragging them to the composer.
export { likelyFirst, rememberStartProject } from './items/start-session'
export { focusPicker, StartSessionPicker } from './items/StartSessionPicker'
export { useStartSessionPicker } from './items/use-start-session-picker'
export { BUILD_APP_SKILL, appKeyState, draggedAppObject, isAppFolder, keyRefusedLine, keyWithArticle } from './apps'

// Keys (the composer's card) and an app being built (the Artifacts tab).
export { AppKeyFields, keyHostsLine } from './install/AppKeyFields'
export { AppKeyLine } from './install/AppKeyLine'
export { AppDataLine } from './install/AppDataLine'
export { AppPreview } from './install/AppPreview'
export { PreviewLinkChip } from './install/PreviewLinkChip'
export { ChangeAppKeyDialog } from './install/ChangeAppKeyDialog'
export { AccountDialogs } from './install/AccountDialog'
export { InstallAppButton } from './install/InstallAppButton'
export { useAppInstallStatus } from './install/use-app-install-status'
export { useAppKeys } from './install/use-app-keys'
export { usePreviewApp } from './install/use-preview-app'
export { ShareAppDialog } from './sharing/ShareAppDialog'
export { useApp } from './use-apps'
export { appsClient } from './client'
