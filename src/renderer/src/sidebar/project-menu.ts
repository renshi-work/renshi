import type { Project, ProjectSettings } from '../../../shared/core/projects'
import { needsYou } from '../../../shared/chats'
import type { SessionMeta } from '../../../shared/core/sessions'
import { projectName, recentProjects } from '@/lib/sessions'

/**
 * The project chip's menu: pinned projects first, then the others, each part most recently used first
 * (`recentProjects`). A query keeps the projects whose name or folder contains it, in the same order.
 */
export function projectMenuOrder(
  projects: Project[],
  sessions: Pick<SessionMeta, 'project' | 'updatedAt'>[],
  settings: Record<string, ProjectSettings>,
  query = ''
): Project[] {
  const byPath = new Map(projects.map((p) => [p.path, p]))
  const ordered = recentProjects(sessions, projects).flatMap((path) => byPath.get(path) ?? [])
  const wanted = query.trim().toLowerCase()
  const matching = wanted ? ordered.filter((p) => p.name.toLowerCase().includes(wanted) || projectName(p.path).toLowerCase().includes(wanted)) : ordered
  const pinned = (p: Project) => !!settings[p.path]?.pinned
  return [...matching.filter(pinned), ...matching.filter((p) => !pinned(p))]
}

/** The projects with a session that needs the user (`needsYou`: an approval, an answer, an error). */
export function projectsNeedingYou(sessions: Pick<SessionMeta, 'project' | 'chats'>[]): Set<string> {
  return new Set(sessions.filter(needsYou).map((s) => s.project))
}
