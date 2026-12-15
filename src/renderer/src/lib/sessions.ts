import type { Project } from '../../../shared/core/projects'
import { isNoProject, NO_PROJECT_NAME } from '../../../shared/core/no-project'
import { worktreeBranch, type SessionMeta } from '../../../shared/core/sessions'
import { lastActivity, sessionLook, workingSince } from '@/lib/session-card'

export function projectName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/** The name of a session's place (`SessionMeta.project`): "No project", the project's name, else its folder's. */
export function placeName(project: string, projects: Pick<Project, 'path' | 'name'>[]): string {
  if (isNoProject(project)) return NO_PROJECT_NAME
  return projects.find((p) => p.path === project)?.name ?? projectName(project)
}

/** The sidebar's three groups, each in the order it shows them (`sidebarSessions`). */
export interface SidebarSessions {
  /** Where it is the user's turn: waiting for an approval or an answer first, then the latest activity first. */
  list: SessionMeta[]
  /** An agent works and nothing in the session waits on the user; the longest-running turn first. */
  working: SessionMeta[]
  /** Settled ones, the latest settled first. */
  settled: SessionMeta[]
}

/** `text` holds every word of `query`, in any case; a blank query matches everything. */
export function matchesQuery(text: string, query: string): boolean {
  const lower = text.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => lower.includes(w))
}

/** Waiting sessions stay pinned on top: their agent is blocked until the user answers. */
export const waitsOnUser = (meta: SessionMeta) => {
  const look = sessionLook(meta)
  return look === 'waiting' || look === 'question'
}

/**
 * The sidebar's list, Working and Settled groups. `project` (a Project.path, or `NO_PROJECT`) keeps one project's sessions. A
 * non-empty `query` keeps the sessions whose title, project name or branch holds every word of it (any case); open
 * matches still go in `list` and `working`, settled ones in `settled` (shown under a "Settled" label). The order of
 * `list` uses `activityAt`, which does not move while an agent writes, so cards stay still.
 */
export function sidebarSessions(
  sessions: SessionMeta[],
  projects: Project[],
  { project, query }: { project: string | null; query: string }
): SidebarSessions {
  const matches = (s: SessionMeta) => matchesQuery([s.title, placeName(s.project, projects), (s.worktree ? worktreeBranch(s.worktree) : '')].join('\n'), query)
  const groups: SidebarSessions = { list: [], working: [], settled: [] }
  for (const s of sessions) {
    if ((project && s.project !== project) || !matches(s)) continue
    groups[s.settledAt ? 'settled' : sessionLook(s) === 'working' ? 'working' : 'list'].push(s)
  }
  groups.list.sort((a, b) => Number(waitsOnUser(b)) - Number(waitsOnUser(a)) || lastActivity(b) - lastActivity(a))
  // A turn with no start time (saved before there was one, or between two queued messages) sorts as it last moved.
  groups.working.sort((a, b) => (workingSince(a) ?? lastActivity(a)) - (workingSince(b) ?? lastActivity(b)))
  groups.settled.sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0) || lastActivity(b) - lastActivity(a))
  return groups
}

/**
 * The order of ⌘1…⌘9 and previous/next session: the cards as the sidebar shows them, the list then Working, of the
 * project chosen in its chip (null: every project); never Settled.
 */
export function orderedSessions(sessions: SessionMeta[], project: string | null = null): SessionMeta[] {
  const { list, working } = sidebarSessions(sessions, [], { project, query: '' })
  return [...list, ...working]
}

/** ⌘1…⌘9: the first nine of `orderedSessions`, each session id with its digit. */
export function sessionShortcuts(sessions: SessionMeta[], project: string | null = null): Map<string, number> {
  return new Map(orderedSessions(sessions, project).slice(0, 9).map((s, i) => [s.id, i + 1]))
}

/** Project paths, most recently used first, then projects without sessions. Never No project. */
export function recentProjects(sessions: Pick<SessionMeta, 'project' | 'updatedAt'>[], projects: Project[]): string[] {
  const used = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).map((s) => s.project).filter((p) => !isNoProject(p))
  return [...new Set([...used, ...[...projects].sort((a, b) => b.addedAt - a.addedAt).map((p) => p.path)])]
}
