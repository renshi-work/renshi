import { findEnvironment } from '../../shared/core/environments'
import { APP_VARIABLE_PREFIX, isAppVariableName } from '../../shared/core/app-variables'
import type { Settings, SettingsAction } from '../../shared/app-settings'
import {
  VARIABLE_NAME,
  declareVariable,
  deleteVariable,
  describeVariable,
  importVariables,
  projectScopes,
  removeFromScope,
  renameVariable,
  scopeEnvironmentId,
  scopeVars,
  setVariableValue,
  variableIdentity,
  type VariableScope
} from '../../shared/variables'

/**
 * The variable actions (`variable.*`): the model's helpers in shared/variables.ts, run here on the
 * settings main holds, so a screen never saves a whole `env` / `projects` map built from its copy.
 * Project '' is Settings → Variables, which only has the global scope.
 */

type Action<T extends SettingsAction['type']> = Extract<SettingsAction, { type: T }>
type Vars = Pick<Settings, 'env' | 'projects'>

/** The scope exists: an environment of the project, the project's shared ones (a project is named), or every project's. */
function checkScope(settings: Settings, project: string, scope: VariableScope) {
  if (scope === 'global') return
  if (!project) throw new Error('Name the project the variable belongs to.')
  const id = scopeEnvironmentId(scope)
  if (id !== undefined && !findEnvironment(settings.projects[project] ?? {}, id)) throw new Error(`No environment "${id}" in this project.`)
}

/** A name the project does not have yet must be one the shells take, and not one Renshi sets. */
function checkNewName(settings: Vars, project: string, key: string) {
  if (variableIdentity(settings, project, key).exists) return
  if (isAppVariableName(key)) throw new Error(`${key}: names starting with ${APP_VARIABLE_PREFIX} are set by Renshi itself in every session.`)
  if (!VARIABLE_NAME.test(key)) throw new Error(`"${key}" is not a valid variable name: letters, digits and _, not starting with a digit.`)
}

/**
 * The agent may not make a saved secret visible: its value would be in the next briefing. Checked in the action, so it
 * holds in every permission mode, and again once the user answered. A secret with no value anywhere may be corrected.
 * A name kept at the global scope has its secrecy in every project, so every project's values count then.
 */
function checkNotSavedSecret(settings: Settings, project: string, key: string) {
  const reached = scopeVars(settings, project, 'global').some((v) => v.key === key) ? [project, ...Object.keys(settings.projects)] : [project]
  const saved = reached.some(
    (path) =>
      variableIdentity(settings, path, key).secret && projectScopes(settings.projects[path]).some((scope) => scopeVars(settings, path, scope).some((v) => v.key === key && v.value))
  )
  if (saved) throw new Error(`${key} is a saved secret: only the user can make it visible, in Project settings → Variables.`)
}

const patch = (next: Vars): Partial<Settings> => ({ env: next.env, projects: next.projects })

export function declareProjectVariable(settings: Settings, action: Action<'variable.declare'>): Partial<Settings> {
  const { project, scope, variable, value } = action
  checkScope(settings, project, scope)
  checkNewName(settings, project, variable.key)
  if (variable.declaredBy === 'agent' && variable.secret === false) checkNotSavedSecret(settings, project, variable.key)
  const declared = declareVariable(settings, project, scope, variable)
  return patch(value ? setVariableValue(declared, project, scope, variable.key, value) : declared)
}

export function setVariable(settings: Settings, action: Action<'variable.set'>): Partial<Settings> {
  const { project, scope, key, value } = action
  checkScope(settings, project, scope)
  checkNewName(settings, project, key)
  return patch(setVariableValue(settings, project, scope, key, value))
}

export function editVariable(settings: Settings, action: Action<'variable.edit'>): Partial<Settings> {
  const { project, key, rename, description, secret, everyProject } = action
  let next: Vars = settings
  let name = key
  if (rename !== undefined && rename !== key) {
    if (variableIdentity(settings, project, rename).exists) throw new Error(`There is already a variable named ${rename}.`)
    checkNewName(settings, project, rename)
    next = renameVariable(next, project, key, rename)
    name = rename
  }
  // Description and secrecy belong to the name: with everyProject, every project's entries follow.
  next = describeVariable(next, project, name, { description, secret })
  if (everyProject) for (const path of Object.keys(next.projects)) if (path !== project) next = describeVariable(next, path, name, { description, secret })
  return patch(next)
}

export function removeVariable(settings: Settings, action: Action<'variable.remove'>): Partial<Settings> {
  checkScope(settings, action.project, action.scope)
  return patch(removeFromScope(settings, action.project, action.scope, action.key))
}

export function deleteProjectVariable(settings: Settings, action: Action<'variable.delete'>): Partial<Settings> {
  const next = deleteVariable(settings, action.project, action.key)
  // Keep the value every project shares; only this project's go.
  return patch(action.keepGlobal ? { ...next, env: settings.env } : next)
}

export function importProjectVariables(settings: Settings, action: Action<'variable.import'>): Partial<Settings> {
  const { project, scope, variables } = action
  checkScope(settings, project, scope)
  for (const v of variables) checkNewName(settings, project, v.key)
  return patch(importVariables(settings, project, scope, variables))
}
