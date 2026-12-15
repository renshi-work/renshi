import { findEnvironment, isSecret, projectEnvironments } from './core/environments'
import { isAppVariableName } from './core/app-variables'
import type { Settings } from './app-settings'
import type { VariableSource } from './core/context'
import type { EnvVar, ProjectEnvironment, ProjectSettings, VariableScope } from './core/projects'

/**
 * The variable model behind the Variables screen, the chat's variable chips and the agent's
 * `project` tools. A variable lives at one or more scopes: every project (`global`, Settings →
 * Variables), the project's shared ones (`project`), or one environment (`env:<id>`). A session
 * in an environment gets environment > project > global; an empty value only declares the name
 * and never hides a wider value. Description and secrecy belong to the name: editing them
 * applies to every scope holding it, and a name secret at any scope is secret everywhere.
 */

export type { VariableScope }

/** A variable at one scope, without its value: what the user entered, as the chat tells main and the agent. */
export interface VariableAt {
  key: string
  scope: VariableScope
}

export const envScope = (id: string): VariableScope => `env:${id}`
export const scopeEnvironmentId = (scope: VariableScope): string | undefined => (scope.startsWith('env:') ? scope.slice(4) : undefined)

/** A variable name as the shells and Playwright accept it. */
export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** A scope as the interface names it: "All projects", "All environments" (the project's shared ones), or the environment's name. */
export function scopeLabel(scope: VariableScope, project: ProjectSettings | undefined): string {
  if (scope === 'global') return 'All projects'
  if (scope === 'project') return 'All environments'
  const id = scopeEnvironmentId(scope)
  return projectEnvironments(project).find((e) => e.id === id)?.name ?? 'Deleted environment'
}

/** Where a variable the agent gets comes from, named like the scopes (the environment's name is not at hand there). */
export function variableSourceLabel(source: VariableSource): string {
  switch (source) {
    case 'app':
      return 'App'
    case 'global':
    case 'project':
      return scopeLabel(source, undefined)
    case 'environment':
      return 'Environment'
  }
}

/** A scope among choices of where a value goes: an environment reads "Staging environment", so "Default" is not taken for a mode. */
export function scopeChoiceLabel(scope: VariableScope, project: ProjectSettings | undefined): string {
  const label = scopeLabel(scope, project)
  if (!scopeEnvironmentId(scope) || /\benvironment$/i.test(label)) return label
  return `${label} environment`
}

/** The variables saved at one scope. */
export function scopeVars(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope): EnvVar[] {
  if (scope === 'global') return settings.env ?? []
  const projectSettings = settings.projects[project]
  if (scope === 'project') return projectSettings?.env ?? []
  return findEnvironment(projectSettings, scopeEnvironmentId(scope))?.env ?? []
}

/** The settings patch that saves `vars` at `scope` (the project's environments are saved as a whole). */
export function withScopeVars(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope, vars: EnvVar[]): Pick<Settings, 'env'> | Pick<Settings, 'projects'> {
  if (scope === 'global') return { env: vars }
  const projectSettings = settings.projects[project] ?? {}
  if (scope === 'project') return { projects: { ...settings.projects, [project]: { ...projectSettings, env: vars } } }
  const id = scopeEnvironmentId(scope)
  const environments = projectEnvironments(projectSettings).map((e): ProjectEnvironment => (e.id === id ? { ...e, env: vars } : e))
  return { projects: { ...settings.projects, [project]: { ...projectSettings, environments } } }
}

/** A value or a declaration at an environment that was deleted meanwhile would be dropped without a word: refused. */
function assertScopeExists(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope) {
  const id = scopeEnvironmentId(scope)
  if (id && !findEnvironment(settings.projects[project], id)) throw new Error('That environment no longer exists.')
}

/** Applies several scope changes in a row; later ones see the earlier ones. */
function applyAll(settings: Pick<Settings, 'env' | 'projects'>, project: string, changes: [VariableScope, (vars: EnvVar[]) => EnvVar[]][]) {
  let next: Pick<Settings, 'env' | 'projects'> = { env: settings.env, projects: settings.projects }
  for (const [scope, change] of changes) {
    const before = scopeVars(next, project, scope)
    const after = change(before)
    // Unchanged scopes are not written: no empty project entry, no synthesized environment saved.
    if (JSON.stringify(after) === JSON.stringify(before)) continue
    next = { ...next, ...withScopeVars(next, project, scope, after) }
  }
  return next
}

/** Every scope of a project, widest first. */
export function projectScopes(project: ProjectSettings | undefined): VariableScope[] {
  return ['global', 'project', ...projectEnvironments(project).map((e) => envScope(e.id))]
}

/** The scopes a session in `environmentId` reads, widest first. */
export function chainOf(environmentId: string): VariableScope[] {
  return ['global', 'project', envScope(environmentId)]
}

/** The description and secrecy a name has across the project's scopes (the first description found, secret if secret anywhere). */
export function variableIdentity(settings: Pick<Settings, 'env' | 'projects'>, project: string, key: string) {
  const entries = projectScopes(settings.projects[project]).flatMap((scope) => scopeVars(settings, project, scope).filter((v) => v.key === key))
  return {
    description: entries.find((v) => v.description?.trim())?.description?.trim(),
    secret: entries.length ? entries.some(isSecret) : true,
    declaredBy: entries.find((v) => v.declaredBy)?.declaredBy,
    exists: entries.length > 0
  }
}

/** Sets a value at one scope, creating the entry (with the name's description and secrecy) when it is not there. */
export function setVariableValue(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope, key: string, value: string) {
  assertScopeExists(settings, project, scope)
  const identity = variableIdentity(settings, project, key)
  return applyAll(settings, project, [
    [
      scope,
      (vars) =>
        vars.some((v) => v.key === key)
          ? vars.map((v) => (v.key === key ? { ...v, value } : v))
          : [...vars, { key, value, description: identity.description, secret: identity.secret, ...(identity.declaredBy && { declaredBy: identity.declaredBy }) }]
    ]
  ])
}

/**
 * Declares a name at a scope without touching any value (what the agent does), and gives the
 * name this description and secrecy everywhere it is saved in the project.
 */
export function declareVariable(
  settings: Pick<Settings, 'env' | 'projects'>,
  project: string,
  scope: VariableScope,
  variable: { key: string; description?: string; secret?: boolean; declaredBy?: 'agent' }
) {
  const { key } = variable
  assertScopeExists(settings, project, scope)
  const next = describeVariable(settings, project, key, { description: variable.description, secret: variable.secret })
  const identity = variableIdentity(next, project, key)
  return applyAll(next, project, [
    [
      scope,
      (vars) =>
        vars.some((v) => v.key === key)
          ? vars
          : [
              ...vars,
              {
                key,
                value: '',
                // A new name has no identity yet: take what was declared.
                description: variable.description?.trim() || identity.description,
                secret: variable.secret ?? identity.secret,
                ...(variable.declaredBy && { declaredBy: variable.declaredBy })
              }
            ]
    ]
  ])
}

/** Changes a name's description and/or secrecy at every scope of the project holding it. */
export function describeVariable(settings: Pick<Settings, 'env' | 'projects'>, project: string, key: string, patch: { description?: string; secret?: boolean }) {
  const change = (vars: EnvVar[]) =>
    vars.map((v) =>
      v.key !== key
        ? v
        : {
            ...v,
            ...(patch.description !== undefined && { description: patch.description.trim() || undefined }),
            ...(patch.secret !== undefined && { secret: patch.secret })
          }
    )
  return applyAll(settings, project, projectScopes(settings.projects[project]).map((scope) => [scope, change]))
}

/** Renames a variable everywhere in the project (and the HTTP sign-ins using it); refused onto a name the project has. */
export function renameVariable(settings: Pick<Settings, 'env' | 'projects'>, project: string, from: string, to: string) {
  // Two entries of one name in a scope would make what a session gets depend on their order.
  if (to !== from && variableIdentity(settings, project, to).exists) throw new Error(`A variable named ${to} already exists.`)
  const change = (vars: EnvVar[]) => vars.map((v) => (v.key === from ? { ...v, key: to } : v))
  const next = applyAll(settings, project, projectScopes(settings.projects[project]).map((scope) => [scope, change]))
  const projectSettings = next.projects[project]
  if (!projectSettings?.environments) return next
  const environments = projectSettings.environments.map((e) => ({
    ...e,
    httpSignIns: e.httpSignIns?.map((s) => ({ ...s, username: s.username === from ? to : s.username, password: s.password === from ? to : s.password }))
  }))
  return { ...next, projects: { ...next.projects, [project]: { ...projectSettings, environments } } }
}

/** Removes the variable from one scope (its value there; a wider one shows through again). */
export function removeFromScope(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope, key: string) {
  return applyAll(settings, project, [[scope, (vars) => vars.filter((v) => v.key !== key)]])
}

/** Removes the variable from every scope of the project (global included). */
export function deleteVariable(settings: Pick<Settings, 'env' | 'projects'>, project: string, key: string) {
  return applyAll(settings, project, projectScopes(settings.projects[project]).map((scope) => [scope, (vars: EnvVar[]) => vars.filter((v) => v.key !== key)]))
}

/** Variable names the environment's HTTP sign-ins use. */
export function signInVariables(environment: ProjectEnvironment | undefined): string[] {
  return [...new Set((environment?.httpSignIns ?? []).flatMap((s) => [s.username, s.password]).filter(Boolean))]
}

/** One scope of one variable, as a grid cell shows it. */
export type VariableCell =
  /** A value saved at this scope (`overrides`: a wider scope also has one). */
  | { state: 'set'; value: string; overrides?: VariableScope }
  /** No value here; this one comes from a wider scope. */
  | { state: 'inherited'; value: string; from: VariableScope }
  /** Needed here (declared on the way, or used by an HTTP sign-in) and no value reaches it. */
  | { state: 'missing' }
  /** Declared at this scope without a value, and not needed by an environment column (global and shared). */
  | { state: 'declared' }
  | { state: 'empty' }

export interface VariableRow {
  key: string
  description?: string
  secret: boolean
  declaredBy?: 'agent'
  /** Environments whose HTTP sign-in uses it. */
  signIns: string[]
  /** By scope, every scope of the project. */
  cells: Record<VariableScope, VariableCell>
}

function cellAt(settings: Pick<Settings, 'env' | 'projects'>, project: string, scope: VariableScope, key: string): EnvVar | undefined {
  return scopeVars(settings, project, scope).find((v) => v.key === key)
}

/** What a session in the environment gets for `key`: the value and where it comes from, or why there is none. */
export function resolveVariable(
  settings: Pick<Settings, 'env' | 'projects'>,
  project: string,
  environmentId: string,
  key: string
): { value: string; from: VariableScope } | { missing: boolean } {
  let found: { value: string; from: VariableScope } | undefined
  let declared = false
  for (const scope of chainOf(environmentId)) {
    const entry = cellAt(settings, project, scope, key)
    if (!entry) continue
    declared = true
    if (entry.value) found = { value: entry.value, from: scope }
  }
  if (found) return found
  const needed = declared || signInVariables(findEnvironment(settings.projects[project], environmentId)).includes(key)
  return { missing: needed }
}

/** The project's variables as the Variables grid shows them, sorted by name. App variables (RENSHI_*) are not included. */
export function variableTable(settings: Pick<Settings, 'env' | 'projects'>, project: string): VariableRow[] {
  const projectSettings = settings.projects[project]
  const environments = projectEnvironments(projectSettings)
  const scopes = projectScopes(projectSettings)
  const keys = new Set<string>()
  for (const scope of scopes) for (const v of scopeVars(settings, project, scope)) if (v.key.trim()) keys.add(v.key.trim())
  for (const e of environments) for (const k of signInVariables(e)) keys.add(k)

  return [...keys].sort((a, b) => a.localeCompare(b)).map((key) => {
    const identity = variableIdentity(settings, project, key)
    const cells = {} as Record<VariableScope, VariableCell>
    const globalEntry = cellAt(settings, project, 'global', key)
    const projectEntry = cellAt(settings, project, 'project', key)
    cells.global = globalEntry?.value ? { state: 'set', value: globalEntry.value } : globalEntry ? { state: 'declared' } : { state: 'empty' }
    cells.project = projectEntry?.value
      ? { state: 'set', value: projectEntry.value, ...(globalEntry?.value && { overrides: 'global' as const }) }
      : globalEntry?.value
        ? { state: 'inherited', value: globalEntry.value, from: 'global' }
        : projectEntry
          ? { state: 'declared' }
          : { state: 'empty' }
    for (const e of environments) {
      const scope = envScope(e.id)
      const own = cellAt(settings, project, scope, key)
      const wider = projectEntry?.value ? { value: projectEntry.value, from: 'project' as const } : globalEntry?.value ? { value: globalEntry.value, from: 'global' as const } : undefined
      if (own?.value) cells[scope] = { state: 'set', value: own.value, ...(wider && { overrides: wider.from }) }
      else if (wider) cells[scope] = { state: 'inherited', ...wider }
      else {
        const resolved = resolveVariable(settings, project, e.id, key)
        cells[scope] = 'missing' in resolved && resolved.missing ? { state: 'missing' } : { state: 'empty' }
      }
    }
    return {
      key,
      description: identity.description,
      secret: identity.secret,
      declaredBy: identity.declaredBy,
      signIns: environments.filter((e) => signInVariables(e).includes(key)).map((e) => e.name),
      cells
    }
  })
}

/** Names needed by the environment that no value reaches. */
export function missingVariables(settings: Pick<Settings, 'env' | 'projects'>, project: string, environmentId: string): string[] {
  const scope = envScope(environmentId)
  return variableTable(settings, project)
    .filter((row) => row.cells[scope]?.state === 'missing')
    .map((row) => row.key)
}

/** Parses a `.env` file: `KEY=value` lines, `export ` prefixes, quotes and comments. */
export function parseDotEnv(text: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    // RENSHI_* are set by the app in every session: never imported.
    if (!match || isAppVariableName(match[1])) continue
    let value = match[2]
    const quote = value[0]
    if ((quote === '"' || quote === "'") && value.lastIndexOf(quote) > 0) {
      value = value.slice(1, value.lastIndexOf(quote))
      if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\"/g, '"')
    } else {
      value = value.replace(/\s+#.*$/, '').trim()
    }
    const existing = out.findIndex((v) => v.key === match[1])
    if (existing !== -1) out.splice(existing, 1)
    out.push({ key: match[1], value })
  }
  return out
}

/** Saves `.env`-style values at one scope; new names get the secrecy given (secret by default). */
export function importVariables(
  settings: Pick<Settings, 'env' | 'projects'>,
  project: string,
  scope: VariableScope,
  variables: { key: string; value: string; secret?: boolean }[]
) {
  let next: Pick<Settings, 'env' | 'projects'> = { env: settings.env, projects: settings.projects }
  for (const v of variables) {
    if (!variableIdentity(next, project, v.key).exists) next = declareVariable(next, project, scope, { key: v.key, secret: v.secret ?? true })
    next = setVariableValue(next, project, scope, v.key, v.value)
  }
  return next
}
