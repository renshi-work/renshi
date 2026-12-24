/**
 * The app's settings (userData/settings.json), on the main side. The screens are in
 * src/renderer/src/settings/; the agent's tools in src/main/tools/settings-server/.
 *
 * - Read: `getSettings`, `onSettingsChange`, and what sessions get from them (session.ts).
 * - Write: only `applySettingsAction` with a `SettingsAction` (shared/app-settings.ts). Screens send
 *   actions over IPC (`settings:apply`), the agent's tools call it directly, so both go
 *   through the same rules. The store's own writer stays private to this folder (ESLint).
 * - A new setting: add it to `Settings`, then decide in src/main/tools/settings-server/access.ts how the
 *   agent edits it (the build fails until you do). A simple value goes in preferences.ts and
 *   is then editable by the agent with nothing more to write.
 */
export { getSettings, onSettingsChange, resetSettings, settingsFile, ensureSettingsFile } from './store'
export { applySettingsAction, setProjectList, settingsPatch } from './actions'
export { agentEnv, sessionSignIns, sessionVariableList, sessionVariables, type ResolvedSignIn } from './session'
export { PREFERENCES, isPreferenceKey, showPreference, type Preference, type PreferenceKey } from './preferences'
