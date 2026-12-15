import { APP_VARIABLES, legacyAppVariableNames } from '../../shared/core/app-variables'
import { findEnvironment, isSecret, mergeEnvVarList, mergeEnvVars } from '../../shared/core/environments'
import type { ContextVariable } from '../../shared/core/context'
import type { EnvVar, HttpSignIn } from '../../shared/core/projects'
import { normalizeUrl } from '../../shared/core/links'
import { getSettings } from './store'
import { isNoProject } from '../../shared/core/no-project'

/** What a session's processes get from the settings: its variables, the agent's environment, HTTP sign-ins. */

/**
 * The user's variables for a session, later ones winning: global (Settings → Environment),
 * then the project's shared ones, then the environment's own. Without an environment
 * (sessions from before environments existed), global and shared only.
 */
export function sessionVariables(project: string, environmentId?: string): Record<string, string> {
  const settings = getSettings()
  const projectSettings = settings.projects[project]
  return mergeEnvVars(settings.env, projectSettings?.env, findEnvironment(projectSettings, environmentId)?.env)
}

/**
 * The app's own variables (`shared/core/app-variables.ts`): the project folder (the session's own in No project), the
 * session's folder (`cwd`; the project folder before a session exists), the environment's name and URL.
 */
function appVariables(project: string, environmentId: string | undefined, cwd: string | undefined): EnvVar[] {
  const app = (def: { key: string; description: string }, value: string): EnvVar => ({ ...def, value, secret: false })
  // No project: its own folder is the root too ("no-project" is not a path).
  const root = isNoProject(project) && cwd ? cwd : project
  const vars = [app(APP_VARIABLES.rootPath, root), app(APP_VARIABLES.workspacePath, cwd ?? root)]
  const environment = findEnvironment(getSettings().projects[project], environmentId)
  if (environment) vars.push(app(APP_VARIABLES.environment, environment.name))
  if (environment?.url?.trim()) vars.push(app(APP_VARIABLES.appUrl, normalizeUrl(environment.url)))
  return vars
}

/** Every variable a session's agent has, with description, secrecy and source, as sessionVariables merges them. */
export function sessionVariableList(project: string, environmentId?: string, cwd?: string): (ContextVariable & { value: string })[] {
  const settings = getSettings()
  const projectSettings = settings.projects[project]
  return mergeEnvVarList<ContextVariable['source']>(
    ['global', settings.env],
    ['project', projectSettings?.env],
    ['environment', findEnvironment(projectSettings, environmentId)?.env],
    ['app', appVariables(project, environmentId, cwd)]
  ).map((v) => ({ key: v.key, value: v.value, description: v.description, secret: isSecret(v), source: v.source }))
}

/**
 * Environment for an agent process, setup script, terminal or test run in `cwd` (the session's
 * folder): the app's own environment, the user's variables, then Renshi's (RENSHI_*), which nothing overrides.
 * Legacy: Renshi's also under their names from before the rename (`legacyAppVariableNames`), below the user's own.
 */
export function agentEnv(project: string, environmentId: string | undefined, cwd: string | undefined): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  const app = mergeEnvVars(appVariables(project, environmentId, cwd))
  return { ...env, ...legacyAppVariableNames(app), ...sessionVariables(project, environmentId), ...app }
}

/** An environment's HTTP sign-in with its credentials looked up in the session's variables. */
export interface ResolvedSignIn extends HttpSignIn {
  /** Unset while the variable is missing or empty: the sign-in is then not answered. */
  usernameValue?: string
  passwordValue?: string
}

/** The HTTP sign-ins of a session's environment, credentials resolved. */
export function sessionSignIns(project: string, environmentId?: string): ResolvedSignIn[] {
  const signIns = findEnvironment(getSettings().projects[project], environmentId)?.httpSignIns ?? []
  if (!signIns.length) return []
  const variables = new Map(sessionVariableList(project, environmentId).map((v) => [v.key, v.value]))
  return signIns.map((s) => ({
    ...s,
    usernameValue: variables.get(s.username) || undefined,
    passwordValue: variables.get(s.password) || undefined
  }))
}
