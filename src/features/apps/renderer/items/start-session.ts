import type { Project } from '../../../../shared/core/projects'
import { appKey, type AppObject, type SessionAppItem } from '../../shared'

/**
 * Which project a session on apps' items starts in: the likely one first, for the list that asks
 * (`StartSessionPicker`).
 */

/** The project picked last, per app and per app and key prefix ("ENG" of ENG-12). */
const PICKED = 'renshi:start-projects'

function picked(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PICKED) ?? '{}')
  } catch {
    return {}
  }
}

/** The keys a pick is kept under, the closest first. */
function pickKeys(objects: AppObject[]): string[] {
  if (!objects.length) return []
  const app = appKey(objects[0].source)
  const prefix = /^(.+)-\d+$/.exec(objects[0].key ?? '')?.[1]
  return prefix ? [`${app} ${prefix}`, app] : [app]
}

export function rememberStartProject(objects: AppObject[], project: string) {
  localStorage.setItem(PICKED, JSON.stringify({ ...picked(), ...Object.fromEntries(pickKeys(objects).map((key) => [key, project])) }))
}

/**
 * `projects` (most recently used first) with the likely one moved to the top: where the items were worked on last (most
 * of them), else the session on screen's, else the last pick for items like these.
 */
export function likelyFirst(projects: Project[], objects: AppObject[], sessions: { project: string; createdAt: number; appItems?: SessionAppItem[] }[], current: string | undefined): Project[] {
  const newest = [...sessions].sort((a, b) => b.createdAt - a.createdAt)
  const workedOn = objects.flatMap(
    (o) => newest.find((s) => s.appItems?.some((a) => a.key === o.key && a.from.includes(appKey(o.source))))?.project ?? []
  )
  const times = (path: string) => workedOn.filter((p) => p === path).length
  const last = picked()
  const guesses = [...workedOn.sort((a, b) => times(b) - times(a)), current, ...pickKeys(objects).map((key) => last[key])]
  const likely = guesses.flatMap((path) => projects.find((p) => p.path === path) ?? [])[0]
  return likely ? [likely, ...projects.filter((p) => p !== likely)] : projects
}
