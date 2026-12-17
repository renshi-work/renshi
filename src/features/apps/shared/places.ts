import { isNoProject, NO_PROJECT_NAME } from '../../../shared/core/no-project'
import type { Project } from '../../../shared/core/projects'
import type { AppManifest } from './apps'
import type { AppInstallation, AppPlace, AppView } from './types'

/** Where an app's views may be, and in which projects an app is: the rules the dialogs draw and main holds them to. */

export const APP_PLACES: readonly AppPlace[] = ['sidebar', 'sessions']

type Rules = Pick<AppManifest, 'places' | 'repository'>
type ProjectFacts = Pick<Project, 'path' | 'git'>

/** Where an app's views may be placed: what its manifest says, else everywhere. */
export const appPlaces = (manifest: Rules | undefined): readonly AppPlace[] => (manifest?.places?.length ? manifest.places : APP_PLACES)

/** Whether an app lives in sessions only: it has nothing to open on its own, and its tools and skills follow its views. */
export const sessionsOnly = (manifest: Rules | undefined): boolean => !appPlaces(manifest).includes('sidebar')

/** The projects a view shows in; undefined = every one. */
export const viewProjects = (view: Pick<AppView, 'project' | 'projects'>): string[] | undefined => view.projects ?? (view.project ? [view.project] : undefined)

/**
 * Why "All projects" leaves a project out, as its row says it; undefined when it covers it. `project`: undefined for No
 * project. An app made for Git repositories (`repository`) is in the others only when the user adds it there.
 */
export const projectProblem = (manifest: Rules | undefined, project: ProjectFacts | undefined): string | undefined =>
  manifest?.repository && !project?.git ? 'Not a Git repository' : undefined

/** Why a view in "All projects" is not in this project's sessions, as the palette's row says it; undefined when it is. */
export const projectNeed = (manifest: Rules | undefined, project: ProjectFacts | undefined): string | undefined =>
  projectProblem(manifest, project) && 'Not a Git repository: add it to this project in the app’s Views'

/**
 * Whether a view shows in the sessions of a project (its path, or No project's). `known`: the project, when it is one.
 * "All projects" leaves out those `projectProblem` names; a project the user chose is always in.
 */
export const viewInProject = (view: Pick<AppView, 'place' | 'project' | 'projects'>, project: string, manifest: Rules | undefined, known: ProjectFacts | undefined): boolean => {
  if (view.place !== 'sessions') return false
  const chosen = viewProjects(view)
  return chosen ? chosen.includes(project) : !projectProblem(manifest, known)
}

/**
 * Whether an app's tools and skills are in a project's chats. One that only allows sessions is where it has a view; any
 * other is in every chat, wherever its views are.
 */
export const appInProject = (installation: Pick<AppInstallation, 'views'>, project: string, manifest: Rules | undefined, known: ProjectFacts | undefined): boolean =>
  !sessionsOnly(manifest) || installation.views.some((view) => viewInProject(view, project, manifest, known))

/**
 * Why a view cannot be saved as it is, undefined when it can. What it already had stays allowed (`before`): an update
 * that narrows an app's places never keeps a view from being renamed. Any project may be chosen, Git or not.
 */
export function viewProblem(view: AppView, before: AppView | undefined, manifest: Rules & { name?: string } | undefined): string | undefined {
  const app = manifest?.name ?? 'This app'
  if (!APP_PLACES.includes(view.place)) return `Not a place for a view: "${String(view.place)}".`
  if (view.place !== before?.place && !appPlaces(manifest).includes(view.place)) return `${app} only shows in ${view.place === 'sidebar' ? 'sessions' : 'the sidebar'}.`
  const projects = viewProjects(view)
  if (!projects) return undefined
  if (!Array.isArray(projects) || !projects.length || projects.some((p) => typeof p !== 'string' || !p)) return 'Choose at least one project.'
  return undefined
}

/** A view as it is saved: its projects in `projects`, each once, and none for the sidebar. */
export function cleanView(view: AppView): AppView {
  const { project: _project, projects: _projects, ...rest } = view
  const projects = view.place === 'sessions' ? viewProjects(view) : undefined
  return { ...rest, ...(projects && { projects: [...new Set(projects)] }) }
}

/** "All projects", "acme-shop", "acme-shop and help-centre", "3 projects". */
export function projectsLabel(projects: readonly string[] | undefined, known: readonly Pick<Project, 'path' | 'name'>[]): string {
  if (!projects) return 'All projects'
  if (projects.length > 2) return `${projects.length} projects`
  return projects.map((path) => (isNoProject(path) ? NO_PROJECT_NAME : (known.find((p) => p.path === path)?.name ?? path.split(/[\\/]/).pop()))).join(' and ')
}

/**
 * The projects after ticking or unticking one: unticking in "All projects" keeps the others (`all`: those the app can be
 * in). The last one stays: a view that shows nowhere is a removed view.
 */
export function toggledProjects(projects: readonly string[] | undefined, path: string, all: readonly string[]): string[] {
  const now = projects ?? all
  if (!now.includes(path)) return [...now, path]
  return now.length > 1 ? now.filter((p) => p !== path) : [...now]
}

/** The view the app brings on a page (its icon is that tab's): the one of that path, its query aside. */
export function viewDef(manifest: Pick<AppManifest, 'views'> | undefined, path: string) {
  const page = (p: string) => p.split('?')[0]
  return manifest?.views?.find((v) => v.path === path) ?? manifest?.views?.find((v) => page(v.path) === page(path))
}
