import { randomUUID } from 'node:crypto'
import { checkLanguage, checkTimeZone, type BrowserIdentity, type IdentityPageSettings, type LinksOpenIn, type ProjectBrowserIdentity } from '../../shared'
import type { BrowserProjectSettings as ProjectSettings, BrowserSettings as Settings } from './types'

/** Browser identities: app-wide (`Settings.browserIdentities`), each with one description, given to projects or not. */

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

/** The identity is given to the project (last) when it is not yet. */
function use(settings: Settings, project: string, id: string): Partial<Settings> {
  const list = own(settings, project).browserIdentities ?? []
  if (list.some((p) => p.identity === id)) return {}
  return withProjectIdentities(settings, project, [...list, { identity: id }])
}

/** Its description, trimmed; an empty text removes it. */
const described = (identity: BrowserIdentity, description: string): BrowserIdentity => {
  const { description: _old, ...rest } = identity
  const text = description.trim()
  return text ? { ...rest, description: text } : rest
}

/**
 * A new identity, or the one already named so (an identity is never created twice); given to `project` when given,
 * and `description` becomes its own when given.
 */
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
  if (description?.trim()) {
    const id = identity.id
    identities = identities.map((i) => (i.id === id ? described(i, description) : i))
  }
  const next = { ...settings, browserIdentities: identities }
  return { browserIdentities: identities, ...(project && use(next, project, identity.id)) }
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

/** Where the links of the chats open: the main browser, Private or an identity. Picking again forgets a deleted one. */
export function openLinksIn(settings: Settings, to: LinksOpenIn): Partial<Settings> {
  switch (to.kind) {
    case 'main':
    case 'private':
      return { linksOpenIn: { kind: to.kind } }
    case 'identity':
      return { linksOpenIn: { kind: 'identity', identity: identityOrThrow(settings, to.identity).id } }
    default:
      throw new Error('Links open in the main browser, a Private browser or an identity.')
  }
}

/**
 * Gone from the app and from every project that used it, with the site views on it; links that opened on it open in a
 * Private browser.
 */
export function deleteIdentity(settings: Settings, id: string): Partial<Settings> {
  const { name } = identityOrThrow(settings, id)
  const { linksOpenIn: links } = settings
  const projects: Settings['projects'] = {}
  for (const [path, project] of Object.entries(settings.projects)) {
    const list = project.browserIdentities?.filter((p) => p.identity !== id)
    const views = project.siteViews?.filter((v) => v.identity !== id)
    projects[path] = { ...project, browserIdentities: list?.length ? list : undefined, ...(project.siteViews && { siteViews: views?.length ? views : undefined }) }
  }
  return {
    browserIdentities: settings.browserIdentities.filter((i) => i.id !== id),
    projects,
    ...(links?.kind === 'identity' && links.identity === id && { linksOpenIn: { kind: 'private', deleted: name } })
  }
}

export function identityUsed(settings: Settings, id: string): Partial<Settings> {
  if (!settings.browserIdentities.some((i) => i.id === id)) return {}
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === id ? { ...i, lastUsedAt: Date.now() } : i)) }
}

/** Gives the identity to the project. */
export function useIdentity(settings: Settings, project: string, id: string): Partial<Settings> {
  identityOrThrow(settings, id)
  return use(settings, project, id)
}

/** The project no longer has it; the identity and its sign-ins stay for the others. */
export function removeIdentity(settings: Settings, project: string, id: string): Partial<Settings> {
  const list = own(settings, project).browserIdentities ?? []
  return withProjectIdentities(settings, project, list.filter((p) => p.identity !== id))
}

/** What it is, read by the agent in every project that has it ('' removes it). */
export function describeIdentity(settings: Settings, id: string, description: string): Partial<Settings> {
  identityOrThrow(settings, id)
  return { browserIdentities: settings.browserIdentities.map((i) => (i.id === id ? described(i, description) : i)) }
}

/** The identities given to a project, with their names and descriptions (unknown ones, deleted since, left out). */
export function projectIdentities(settings: Settings, project: string): (ProjectBrowserIdentity & { name: string; description?: string })[] {
  return (own(settings, project).browserIdentities ?? []).flatMap((p) => {
    const identity = settings.browserIdentities.find((i) => i.id === p.identity)
    return identity ? [{ identity: p.identity, name: identity.name, ...(identity.description && { description: identity.description }) }] : []
  })
}

/** The identity is given to the project (an unknown id, or none, is not). */
export function identityGiven(settings: Settings, project: string, id: string | undefined): boolean {
  return !!id && projectIdentities(settings, project).some((i) => i.identity === id)
}
