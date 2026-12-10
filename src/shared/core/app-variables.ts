import { LEGACY_NAMES } from './legacy-names'

/**
 * The variables Renshi sets itself in every agent, terminal, setup script and test run of a session.
 * Read-only: shown in the Variables screen, never stored in settings, and their prefix is reserved.
 */
export const APP_VARIABLE_PREFIX = 'RENSHI_'

export const APP_VARIABLES = {
  rootPath: { key: 'RENSHI_ROOT_PATH', description: 'The project folder: your own checkout' },
  workspacePath: { key: 'RENSHI_WORKSPACE_PATH', description: 'The session’s folder: its own copy of the repository' },
  environment: { key: 'RENSHI_ENVIRONMENT', description: 'Name of the environment the session runs against' },
  appUrl: { key: 'RENSHI_APP_URL', description: 'URL the application under test starts at' }
} as const

/** A name the user cannot give a variable of their own. */
export const isAppVariableName = (name: string) => name.toUpperCase().startsWith(APP_VARIABLE_PREFIX)

/** Saved text naming the app's variables by an earlier name (OC_*, then the one before Renshi): `renameLegacyText` in `legacy-names.ts`. */

/**
 * Legacy, for a transition: the app's variables under the name they had before Renshi (`<old prefix>ROOT_PATH`…), read
 * by files the agent wrote in the user's repository then (Playwright configs, scripts). Set beside the current ones in
 * every process's environment (main's `agentEnv`), never listed: not in the Variables grid, not in the briefing.
 */
export function legacyAppVariableNames(env: Record<string, string>): Record<string, string> {
  const legacy: Record<string, string> = {}
  for (const { key } of Object.values(APP_VARIABLES)) {
    const value = env[key]
    if (value !== undefined) legacy[LEGACY_NAMES.envPrefix + key.slice(APP_VARIABLE_PREFIX.length)] = value
  }
  return legacy
}
