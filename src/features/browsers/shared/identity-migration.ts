import type { BrowserIdentity, ProjectBrowserIdentity } from './types'

/**
 * settings.json saved while a project gave each identity its own description and the agent's access (Allow / Ask /
 * Never): Allow and Ask become given, Never is taken out of the project, and the descriptions become the identity's
 * own. Pure: `src/main/settings/load.ts` runs it on every load, and it leaves a migrated file as it is (no project
 * entry has `agentAccess` or `description` any more, and the history is not read).
 */

/** A project's identity as saved before "given". */
type LegacyProjectIdentity = ProjectBrowserIdentity & { description?: unknown; agentAccess?: unknown }

/** When each project last browsed on an identity (epoch ms by project folder), read from its history. */
export type IdentityLastUse = (identity: string) => Record<string, number>

const isLegacy = (entry: LegacyProjectIdentity) => 'agentAccess' in entry || 'description' in entry

/** A project of the file still gives an identity its access or its own description: the migration has work to do. */
export function hasLegacyProjectIdentities(projects: unknown): boolean {
  if (!projects || typeof projects !== 'object') return false
  return Object.values(projects as Record<string, { browserIdentities?: unknown }>).some(
    (p) => Array.isArray(p?.browserIdentities) && (p.browserIdentities as LegacyProjectIdentity[]).some((e) => !!e && typeof e === 'object' && isLegacy(e))
  )
}

/**
 * The identities with their description, and the projects with only the identities given to them. Where projects
 * described one identity differently, the text of the project that browsed on it last wins (`lastUse`, called only
 * then), else the first project in order that has a text. An identity that already has a description keeps it.
 */
export function migrateProjectIdentities<P extends { browserIdentities?: ProjectBrowserIdentity[] }>(
  identities: BrowserIdentity[],
  projects: Record<string, P>,
  lastUse: IdentityLastUse
): { browserIdentities: BrowserIdentity[]; projects: Record<string, P> } {
  if (!hasLegacyProjectIdentities(projects)) return { browserIdentities: identities, projects }

  const texts = new Map<string, { project: string; text: string }[]>()
  const migrated: Record<string, P> = {}
  for (const [path, project] of Object.entries(projects)) {
    if (!Array.isArray(project.browserIdentities)) {
      migrated[path] = project
      continue
    }
    const given: ProjectBrowserIdentity[] = []
    for (const entry of project.browserIdentities as LegacyProjectIdentity[]) {
      const text = typeof entry.description === 'string' ? entry.description.trim() : ''
      if (text) texts.set(entry.identity, [...(texts.get(entry.identity) ?? []), { project: path, text }])
      if (entry.agentAccess !== 'never') given.push({ identity: entry.identity })
    }
    migrated[path] = { ...project, browserIdentities: given.length ? given : undefined }
  }

  const browserIdentities = identities.map((identity) => {
    const found = texts.get(identity.id)
    if (identity.description?.trim() || !found) return identity
    return { ...identity, description: chosenText(identity.id, found, lastUse) }
  })
  return { browserIdentities, projects: migrated }
}

function chosenText(identity: string, found: { project: string; text: string }[], lastUse: IdentityLastUse): string {
  if (new Set(found.map((f) => f.text)).size === 1) return found[0].text
  const used = lastUse(identity)
  let best = found[0]
  for (const f of found) if ((used[f.project] ?? -Infinity) > (used[best.project] ?? -Infinity)) best = f
  return best.text
}

/** A history's visits.jsonl read as the latest visit per project (retitle lines and lines that will not parse skipped). */
export function lastUseByProject(jsonl: string): Record<string, number> {
  const latest: Record<string, number> = {}
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue
    let visit: unknown
    try {
      visit = JSON.parse(line)
    } catch {
      continue
    }
    if (!visit || typeof visit !== 'object') continue
    const { project, at } = visit as { project?: unknown; at?: unknown }
    if (typeof project !== 'string' || typeof at !== 'number') continue
    if (at > (latest[project] ?? -Infinity)) latest[project] = at
  }
  return latest
}

/** The folder of a history (an identity id, or `private`) under `<userData>/browser-history`. */
export const historyFolderName = (key: string) => key.replace(/[^\w.-]/g, '_')
