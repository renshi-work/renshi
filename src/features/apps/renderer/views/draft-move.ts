import { projectsLabel, viewInProject, viewProjects, type AppsSettingsPart } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import { readSettings } from '@/hooks/use-settings'
import { dispatchPills, readPills } from '@/workspace/pills'
import { viewPill } from '../pages/app-pages'
import { appManifest } from '../use-apps'
import type { PlacedView, ViewSession } from './app-views'

/**
 * The new session page moving to another project (docs/architecture/views-before-first-message-plan.md, question 2):
 * which of its open views that project's sessions do not show, and the words of the dialog that asks first.
 */

/** An open view the project moved to does not show, and why, in the user's words. */
export interface LeavingView extends PlacedView {
  why: string
}

const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/**
 * The views open on the page (`open`: its pills' keys, in their order) that are not in `to`'s sessions: placed in other
 * projects only, or in "All projects" while their app is made for Git and `to` is not a repository. `names`: the
 * projects, for the reasons.
 */
export function leavingViews(settings: Pick<AppsSettingsPart, 'apps'>, open: readonly string[], to: ViewSession, names: readonly Pick<Project, 'path' | 'name'>[]): LeavingView[] {
  const views = settings.apps.flatMap((installation) => installation.views.filter((view) => view.place === 'sessions').map((view) => ({ installation, view })))
  const name = projectsLabel([to.project], names)
  return open.flatMap((key) => {
    const placed = views.find(({ view }) => viewPill(view.id) === key)
    if (!placed || viewInProject(placed.view, to.project, to.manifest(placed.installation.app), to.known)) return []
    const chosen = viewProjects(placed.view)
    const why = !chosen
      ? `${placed.installation.name} is made for Git repositories, and ${name} isn’t one`
      : chosen.length > 2
        ? `Shown only in the sessions of ${chosen.length} projects`
        : `Shown only in ${projectsLabel(chosen, names)}’s sessions`
    return [{ ...placed, why }]
  })
}

/** What the dialog says: its title over every view it lists, the line under it, and its button, by what still closes. */
export function moveWords({ project, views, closing, browsers }: {
  /** The project's name. */
  project: string
  /** The names of the views listed. */
  views: readonly string[]
  /** Those of them that would close (not added to the project meanwhile). */
  closing: readonly string[]
  /** The names of the page's browsers, which stay open. */
  browsers: readonly string[]
}): { title: string; description: string; confirm: string } {
  const title = views.length === 1 ? `${views[0]} isn’t in ${project}` : `${views.length} views aren’t in ${project}`
  const stay = browsers.length === 0 ? '' : `; the ${listFormat.format(browsers)} ${browsers.length === 1 ? 'browser stays' : 'browsers stay'} open either way`
  const description = closing.length
    ? `A view placed elsewhere closes when the page moves to ${project}. Add it to ${project} to keep it open${stay}.`
    : 'Nothing closes: the move keeps every view open.'
  const confirm = closing.length === 0 ? `Move to ${project}` : closing.length === 1 ? `Move and close ${closing[0]}` : `Move and close ${closing.length} views`
  return { title, description, confirm }
}

/** The views open in a session's workspace that `project`'s sessions do not show, as the settings and its pills are now. */
export const openViewsLeaving = (sessionId: string, project: Project, projects: readonly Project[]): LeavingView[] =>
  leavingViews(readSettings(), readPills(sessionId).order, { project: project.path, known: project, manifest: appManifest }, projects)

/** The views leaving each page while main moves it (`viewsLeave`), by session: their tab shows no `RemovedView` meanwhile. */
const leaving = new Map<string, ReadonlySet<string>>()
const leavingListeners = new Set<() => void>()
const leavingChanged = () => leavingListeners.forEach((listener) => listener())

/** The view is leaving the page as it moves: its tab is not told it was removed. */
export const isLeaving = (sessionId: string, viewId: string): boolean => !!leaving.get(sessionId)?.has(viewId)

/** Hears `viewsLeave` begin and end. */
export function onLeavingChange(listener: () => void): () => void {
  leavingListeners.add(listener)
  return () => leavingListeners.delete(listener)
}

/**
 * The page is about to move to `project`: the views its sessions do not show are leaving. Until `done`, none shows
 * `RemovedView` (the move may come first); `done(true)`, the move went through: their pills close. `done(false)`: it
 * did not, and they stay open, as the project they are in.
 */
export function viewsLeave(sessionId: string, project: Project, projects: readonly Project[]): (moved: boolean) => void {
  const ids = openViewsLeaving(sessionId, project, projects).map(({ view }) => view.id)
  leaving.set(sessionId, new Set(ids))
  leavingChanged()
  return (moved) => {
    if (moved) for (const id of ids) dispatchPills(sessionId, { type: 'close', key: viewPill(id) })
    leaving.delete(sessionId)
    leavingChanged()
  }
}
