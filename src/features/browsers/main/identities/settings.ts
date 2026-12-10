import { randomUUID } from 'node:crypto'
import { checkLanguage, checkTimeZone, type BrowserIdentity, type IdentityAccess, type IdentityPageSettings, type ProjectBrowserIdentity } from '../../shared'
import type { BrowserProjectSettings as ProjectSettings, BrowserSettings as Settings } from './types'

/** Browser identities: app-wide names (`Settings.browserIdentities`), used per project with a description and the agent's access. */

const own = (settings: Settings, project: string): ProjectSettings => settings.projects[project] ?? {}

const withProjectIdentities = (settings: Settings, project: string, list: ProjectBrowserIdentity[]): Partial<Settings> => ({
  projects: { ...settings.projects, [project]: { ...own(settings, project), browserIdentities: list.length ? list : undefined } }
})

function identityOrThrow(settings: Settings, id: string): BrowserIdentity {
  const identity = settings.browserIdentities.find((i) => i.id === id)
  if (!identity) throw new Error('That identity no longer exists.')
  return identity
}

const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim()

const byName = (settings: Settings, name: string) => settings.browserIdentities.find((i) => i.name.toLowerCase() === name.toLowerCase())

/** The project uses the identity (added last, agent access Ask) when it does not yet. */
function use(settings: Settings, project: string, id: string, description?: string): Partial<Settings> {
  const list = own(settings, project).browserIdentities ?? []
  const existing = list.find((p) => p.identity === id)
  const text = description?.trim()
  if (existing) {
    if (!text) return {}
    return withProjectIdentities(settings, project, list.map((p) => (p === existing ? { ...p, description: text } : p)))
  }
  return withProjectIdentities(settings, project, [...list, { identity: id, agentAccess: 'ask', ...(text && { description: text }) }])
}

/** A new identity, or the one already named so (an identity is never created twice); used by `project` when given. */
export function createIdentity(settings: Settings, name: string, project?: string, description?: string): Partial<Settings> {
  const clean = cleanName(name)
  if (!clean) throw new Error('Give the identity a name.')
  if (clean.length > 40) throw new Error('Keep the name under 40 characters.')
  let identities = settings.browserIdentities
  let identity = byName(settings, clean)
  if (!identity) {
    identity = { id: randomUUID(), name: clean, createdAt: Date.now() }
    identities = [...identities, identity]
  }
  const next = { ...settings, browserIdentities: identities }
  return { browserIdentities: identities, ...(project && use(next, project, identity.id, description)) }
}

export function renameIdentity(settings: Settings, id: string, name: string): Partial<Settings> {
  identityOrThrow(settings, id)
  const clean = cleanName(name)
  if (!clean) throw new Error('Give the identity a name.')
  if (clean.length > 40) throw new Error('Keep the name under 40 characters.')
  const other = byName(settings, clean)
  if (other && other.id !== id) throw new Error(`There is already an identity named "${other.name}".`)
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === id ? { ...i, name: clean } : i)) }
}

/** What its pages get; a key left out stays as it is, '' goes back to the computer's. */
export function configureIdentity(
  settings: Settings,
  id: string,
  patch: { [K in keyof IdentityPageSettings]?: IdentityPageSettings[K] | '' }
): Partial<Settings> {
  const next: BrowserIdentity = { ...identityOrThrow(settings, id) }
  if (patch.language !== undefined) {
    if (patch.language) next.language = checkLanguage(patch.language)
    else delete next.language
  }
  if (patch.timeZone !== undefined) {
    if (patch.timeZone) next.timeZone = checkTimeZone(patch.timeZone)
    else delete next.timeZone
  }
  if (patch.colorScheme !== undefined) {
    if (patch.colorScheme && patch.colorScheme !== 'light' && patch.colorScheme !== 'dark') throw new Error('Appearance is light, dark or the computer\'s.')
    if (patch.colorScheme) next.colorScheme = patch.colorScheme
    else delete next.colorScheme
  }
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === id ? next : i)) }
}

/** Gone from the app and from every project that used it. */
export function deleteIdentity(settings: Settings, id: string): Partial<Settings> {
  identityOrThrow(settings, id)
  const projects: Settings['projects'] = {}
  for (const [path, project] of Object.entries(settings.projects)) {
    const list = project.browserIdentities?.filter((p) => p.identity !== id)
    projects[path] = { ...project, browserIdentities: list?.length ? list : undefined }
  }
  return { browserIdentities: settings.browserIdentities.filter((i) => i.id !== id), projects }
}

export function identityUsed(settings: Settings, id: string): Partial<Settings> {
  if (!settings.browserIdentities.some((i) => i.id === id)) return {}
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === id ? { ...i, lastUsedAt: Date.now() } : i)) }
}

export function useIdentity(settings: Settings, project: string, id: string, description?: string): Partial<Settings> {
  identityOrThrow(settings, id)
  return use(settings, project, id, description)
}

/** The project stops using it; the identity and its sign-ins stay for the others. */
export function removeIdentity(settings: Settings, project: string, id: string): Partial<Settings> {
  const list = own(settings, project).browserIdentities ?? []
  return withProjectIdentities(settings, project, list.filter((p) => p.identity !== id))
}

function projectIdentityOrThrow(settings: Settings, project: string, id: string): ProjectBrowserIdentity[] {
  const list = own(settings, project).browserIdentities ?? []
  if (!list.some((p) => p.identity === id)) throw new Error('This project does not use that identity.')
  return list
}

export function describeIdentity(settings: Settings, project: string, id: string, description: string): Partial<Settings> {
  const list = projectIdentityOrThrow(settings, project, id)
  const text = description.trim()
  return withProjectIdentities(
    settings,
    project,
    list.map((p) => (p.identity === id ? { identity: p.identity, agentAccess: p.agentAccess, ...(text && { description: text }) } : p))
  )
}

export function identityAccess(settings: Settings, project: string, id: string, access: IdentityAccess): Partial<Settings> {
  if (!['allow', 'ask', 'never'].includes(access)) throw new Error('Agent access is allow, ask or never.')
  const list = projectIdentityOrThrow(settings, project, id)
  return withProjectIdentities(settings, project, list.map((p) => (p.identity === id ? { ...p, agentAccess: access } : p)))
}

/** The identities a project uses, with their names (unknown ones, deleted since, left out). */
export function projectIdentities(settings: Settings, project: string): (ProjectBrowserIdentity & { name: string })[] {
  return (own(settings, project).browserIdentities ?? []).flatMap((p) => {
    const identity = settings.browserIdentities.find((i) => i.id === p.identity)
    return identity ? [{ ...p, agentAccess: p.agentAccess ?? 'ask', name: identity.name }] : []
  })
}
