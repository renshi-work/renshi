import type { BrowserIdentity, BrowserSettings, ProjectBrowserIdentity } from '../shared'
import { relativeTime } from '@/lib/time'
import { projectName } from '@/lib/sessions'

/** An identity as a project uses it. */
export interface ProjectIdentity {
  identity: BrowserIdentity
  use: ProjectBrowserIdentity
}

/** The identities a project uses, in its order. */
export function projectIdentities(settings: BrowserSettings, project: string): ProjectIdentity[] {
  return (settings.projects[project]?.browserIdentities ?? []).flatMap((use) => {
    const identity = settings.browserIdentities.find((i) => i.id === use.identity)
    return identity ? [{ identity, use }] : []
  })
}

/** The app's identities a project does not use yet. */
export function unusedIdentities(settings: BrowserSettings, project: string): BrowserIdentity[] {
  const used = new Set((settings.projects[project]?.browserIdentities ?? []).map((p) => p.identity))
  return settings.browserIdentities.filter((i) => !used.has(i.id))
}

/** The names of the projects using an identity (`names` gives a project's own name; else its folder's). */
export function identityProjects(settings: BrowserSettings, id: string, names?: Map<string, string>): string[] {
  return Object.entries(settings.projects)
    .filter(([, project]) => project.browserIdentities?.some((p) => p.identity === id))
    .map(([path]) => names?.get(path) ?? projectName(path))
}

const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** "shop-web and admin-portal". */
export const nameList = (names: string[]) => listFormat.format(names)

/** "Used 2 min ago", "Never". */
export const identityLastUsed = (identity: BrowserIdentity) => (identity.lastUsedAt ? `Used ${relativeTime(identity.lastUsedAt)}` : 'Never')
