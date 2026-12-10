import { findEnvironment, projectEnvironments } from '../../shared/core/environments'
import { checkSignInAddress, freeVariableName, siteAddress } from '../../shared/core/http-sign-in'
import type { HttpSignIn, ProjectEnvironment, ProjectSettings, ProjectTextField } from '../../shared/core/projects'
import type { Settings, SettingsAction } from '../../shared/app-settings'
import { chainOf, declareVariable, envScope, scopeVars, variableIdentity } from '../../shared/variables'
import { randomUUID } from 'node:crypto'

/** A project's settings: environments, HTTP sign-in, variables, scripts and notes. */

const own = (settings: Settings, project: string): ProjectSettings => settings.projects[project] ?? {}

const withProject = (settings: Settings, project: string, patch: Partial<ProjectSettings>): Partial<Settings> => ({
  projects: { ...settings.projects, [project]: { ...own(settings, project), ...patch } }
})

/** Changes one environment (the default one is saved when the project had none yet). */
const withEnvironment = (settings: Settings, project: string, id: string, patch: Partial<ProjectEnvironment>): Partial<Settings> =>
  withProject(settings, project, { environments: projectEnvironments(own(settings, project)).map((e) => (e.id === id ? { ...e, ...patch } : e)) })

function environmentOrThrow(settings: Settings, project: string, id: string): ProjectEnvironment {
  const environment = findEnvironment(own(settings, project), id)
  if (!environment) throw new Error(`No environment "${id}" in this project.`)
  return environment
}

/** Creates the environment (unknown id) or updates the given fields; `makeDefault` preselects it for new sessions. */
export function saveEnvironment(settings: Settings, action: Extract<SettingsAction, { type: 'environment.save' }>): Partial<Settings> {
  const { project, environment, makeDefault } = action
  const environments = projectEnvironments(own(settings, project))
  const existing = environments.find((e) => e.id === environment.id)
  const name = environment.name?.trim()
  if (!existing && !name) throw new Error('Give the new environment a name.')
  if (name && environments.some((e) => e.id !== environment.id && e.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`There is already an environment named "${name}".`)
  }
  const next: ProjectEnvironment = {
    ...(existing ?? { id: environment.id, name: name! }),
    ...(name && { name }),
    ...(environment.url !== undefined && { url: environment.url.trim() || undefined }),
    ...(environment.branch !== undefined && { branch: environment.branch.trim() || undefined })
  }
  return withProject(settings, project, {
    environments: existing ? environments.map((e) => (e.id === existing.id ? next : e)) : [...environments, next],
    ...(makeDefault && { defaultEnvironment: next.id })
  })
}

/** Removes an environment with its variables and sign-ins; the default moves to the first one left. */
export function removeEnvironment(settings: Settings, project: string, id: string): Partial<Settings> {
  const current = own(settings, project)
  const environments = projectEnvironments(current)
  environmentOrThrow(settings, project, id)
  if (environments.length === 1) throw new Error('A project keeps at least one environment.')
  const next = environments.filter((e) => e.id !== id)
  const defaultId = current.defaultEnvironment && current.defaultEnvironment !== id && next.some((e) => e.id === current.defaultEnvironment) ? current.defaultEnvironment : next[0].id
  return withProject(settings, project, { environments: next, defaultEnvironment: defaultId })
}

/**
 * Sets the HTTP sign-in of a site in an environment; the credentials are variable NAMES, declared
 * in that environment when no scope has them yet (never a value).
 */
export function saveSignIn(settings: Settings, action: Extract<SettingsAction, { type: 'sign-in.save' }>): Partial<Settings> {
  const { project, environment: environmentId, username, password } = action
  const site = checkSignInAddress(action.address)
  if (!site.ok) throw new Error(site.message)
  const environment = environmentOrThrow(settings, project, environmentId)
  const address = site.path === '/' ? site.origin : `${site.origin}${site.path}`
  let next: Pick<Settings, 'env' | 'projects'> = { env: settings.env, projects: settings.projects }
  for (const [key, secret, what] of [
    [username, false, 'username'],
    [password, true, 'password']
  ] as const) {
    if (!variableIdentity(next, project, key).exists) {
      next = { ...next, ...declareVariable(next, project, envScope(environment.id), { key, description: `HTTP sign-in ${what} for ${address}`, secret, declaredBy: 'agent' }) }
    }
  }
  const current = next.projects[project] ?? {}
  const environments = projectEnvironments(current).map((e): ProjectEnvironment => {
    if (e.id !== environment.id) return e
    const signIns = e.httpSignIns ?? []
    const same = signIns.find((s) => s.address === address)
    const entry: HttpSignIn = { id: same?.id ?? randomUUID(), address, username, password }
    return { ...e, httpSignIns: same ? signIns.map((s) => (s === same ? entry : s)) : [...signIns, entry] }
  })
  return { env: next.env, projects: { ...next.projects, [project]: { ...current, environments } } }
}

/** Removes a sign-in, by its site's address (the agent) or its row's id (the screen); its variables stay. */
export function removeSignIn(settings: Settings, action: Extract<SettingsAction, { type: 'sign-in.remove' }>): Partial<Settings> {
  const environment = environmentOrThrow(settings, action.project, action.environment)
  const signIns = environment.httpSignIns ?? []
  let gone: HttpSignIn | undefined
  if (action.id !== undefined) {
    gone = signIns.find((s) => s.id === action.id)
    if (!gone) throw new Error(`${environment.name} has no such HTTP sign-in.`)
  } else {
    const site = checkSignInAddress(action.address ?? '')
    const normalized = site.ok ? siteAddress(site) : (action.address ?? '')
    gone = signIns.find((s) => s.address === normalized)
    if (!gone) throw new Error(`${environment.name} has no HTTP sign-in for ${normalized}.`)
  }
  return withEnvironment(settings, action.project, environment.id, { httpSignIns: signIns.filter((s) => s !== gone) })
}

/**
 * One sign-in row as the Settings screen edits it, by id (an unknown id adds the row). Fields left empty are a
 * draft (the browser skips it); an address given must be a site. `declare` declares a free HTTP_USERNAME /
 * HTTP_PASSWORD in the environment and puts it in that field.
 */
export function editSignIn(settings: Settings, action: Extract<SettingsAction, { type: 'sign-in.edit' }>): Partial<Settings> {
  const { project, id, declare } = action
  const environment = environmentOrThrow(settings, project, action.environment)
  const signIns = environment.httpSignIns ?? []
  const existing = signIns.find((s) => s.id === id)
  const row: HttpSignIn = { ...(existing ?? { id, address: '', username: '', password: '' }) }
  if (action.address !== undefined) {
    const site = action.address.trim() ? checkSignInAddress(action.address) : null
    if (site && !site.ok) throw new Error(site.message)
    row.address = site?.ok ? siteAddress(site) : ''
  }
  if (action.username !== undefined) row.username = action.username
  if (action.password !== undefined) row.password = action.password
  let vars: Pick<Settings, 'env' | 'projects'> = { env: settings.env, projects: settings.projects }
  if (declare) {
    const taken = chainOf(environment.id).flatMap((scope) => scopeVars(vars, project, scope).map((v) => v.key))
    const key = freeVariableName(declare === 'username' ? 'HTTP_USERNAME' : 'HTTP_PASSWORD', taken)
    vars = declareVariable(vars, project, envScope(environment.id), {
      key,
      description: `HTTP sign-in ${declare} for ${row.address || environment.name}`,
      secret: declare === 'password'
    })
    row[declare] = key
  }
  const httpSignIns = existing ? signIns.map((s) => (s === existing ? row : s)) : [...signIns, row]
  return { env: vars.env, ...withEnvironment({ ...settings, ...vars }, project, environment.id, { httpSignIns }) }
}

/** New sessions of the project start in a separate copy (true, the default) or in the project folder. */
export const projectWorktrees = (settings: Settings, project: string, separateCopy: boolean): Partial<Settings> =>
  withProject(settings, project, { worktrees: separateCopy })

/** Text settings (setup script, run command, project instructions, app repository, Playwright config); empty clears one. */
export function projectFields(settings: Settings, project: string, fields: Partial<Pick<ProjectSettings, ProjectTextField>>): Partial<Settings> {
  const clean = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v?.trim() ? v : undefined]))
  return withProject(settings, project, clean)
}

/** The avatar's own letters (up to two letters or digits, kept as typed) and colour (1–8); '' and 0 go back to the automatic ones. */
export function projectAvatarPatch(settings: Settings, action: Extract<SettingsAction, { type: 'project.avatar' }>): Partial<Settings> {
  const avatar = { ...own(settings, action.project).avatar }
  if (action.letters !== undefined) {
    const letters = action.letters.trim()
    if (letters && !/^[\p{L}\p{N}]{1,2}$/u.test(letters)) throw new Error('Avatar letters are one or two letters or digits.')
    avatar.letters = letters || undefined
  }
  if (action.color !== undefined) {
    if (!Number.isInteger(action.color) || action.color < 0 || action.color > 8) throw new Error('The avatar colour is 1 to 8, or 0 for the automatic one.')
    avatar.color = action.color || undefined
  }
  return withProject(settings, action.project, { avatar: avatar.letters || avatar.color ? avatar : undefined })
}

/** Pinned projects lead the sidebar's project menu. */
export const projectPinned = (settings: Settings, project: string, pinned: boolean): Partial<Settings> =>
  withProject(settings, project, { pinned: pinned || undefined })

/** A removed project's settings go with it. */
export function forgetProject(settings: Settings, project: string): Partial<Settings> {
  const { [project]: _removed, ...rest } = settings.projects
  return { projects: rest }
}
