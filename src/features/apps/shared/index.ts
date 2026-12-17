/** The apps feature's shared side: its types, its rules, its contract and its Attachable kind (see ../CLAUDE.md). */
export type * from './types'
export * from './apps'
export * from './keys'
export * from './mail'
export * from './pages'
export { settingsForApps, type SettingsWithVariables } from './settings-for-apps'
export { appsContract, type AppPageRequest, type AppsCalls, type AppsEvents, type ShownAppPage } from './contract'
export { appItemSharedKind } from './kind'
