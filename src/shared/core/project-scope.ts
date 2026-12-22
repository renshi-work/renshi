import { isNoProject } from './no-project'

/**
 * The projects something is in (a skill, tracing): every project, or the selected ones. Under All projects `projects`
 * keeps the last selection, which Selected projects brings back.
 */
export interface ProjectScope {
  all: boolean
  projects: string[]
}

export const ALL_PROJECTS: ProjectScope = { all: true, projects: [] }

/** Whether `project` (a path, or No project) is in the scope; no scope is All projects. No project only under All. */
export function inScope(scope: ProjectScope | undefined, project: string): boolean {
  if (!scope || scope.all) return true
  return !isNoProject(project) && scope.projects.includes(project)
}

/**
 * All projects on or off. Off brings the last selection back; with none kept, every current project, so switching to
 * Selected changes nothing the first time.
 */
export function withAll(scope: ProjectScope | undefined, all: boolean, current: string[]): ProjectScope {
  const kept = scope?.projects ?? []
  if (all) return { all: true, projects: kept }
  return { all: false, projects: kept.length ? kept : unique(current) }
}

/**
 * One project's switch, always live: off under All projects keeps every other current project in (and goes to
 * Selected); on adds it, off takes it out.
 */
export function withProject(scope: ProjectScope | undefined, project: string, on: boolean, current: string[]): ProjectScope {
  const base = scope ?? ALL_PROJECTS
  if (base.all) return on ? base : { all: false, projects: unique(current).filter((p) => p !== project) }
  const others = base.projects.filter((p) => p !== project)
  if (!on) return { all: false, projects: others }
  return { all: false, projects: base.projects.includes(project) ? base.projects : [...others, project] }
}

const unique = (paths: string[]) => [...new Set(paths)]
