import { projectProblem, viewProjects, type AppInstallation, type AppsSettingsPart, type AppView } from '../../shared'
import { onSettingsChange, readSettings, saveSettings } from '@/hooks/use-settings'
import { dispatchPills, readPills } from '@/workspace/pills'
import { viewPill } from '../pages/app-pages'
import { placedViews, type PlacedView, type ViewSession } from './app-views'

/**
 * Views taken out of a project's sessions while a session had their tab open: the tab stays until it is closed, saying
 * so, with "Show it here again". For this launch, as the pills.
 */

/** The sessions' views deleted while Renshi runs, as they were, by id. */
const gone = new Map<string, { installationId: string; view: AppView }>()
let started = false

/** Remembers the views deleted from now on. */
export function watchRemovedViews() {
  if (started) return
  started = true
  let before = readSettings().apps
  onSettingsChange(() => {
    const { apps } = readSettings()
    if (apps === before) return
    const kept = new Set(apps.flatMap((a) => a.views.map((v) => v.id)))
    for (const { id, views } of before) for (const view of views) if (view.place === 'sessions' && !kept.has(view.id)) gone.set(view.id, { installationId: id, view })
    before = apps
  })
}

/** The views whose tab is open in a session (`open`: its pills' keys) though they are not in its project any more. */
export function removedViews(
  settings: Pick<AppsSettingsPart, 'apps' | 'viewOrder'>,
  session: ViewSession,
  open: readonly string[],
  deleted: ReadonlyMap<string, { installationId: string; view: AppView }> = gone
): PlacedView[] {
  const placed = new Set(placedViews(settings, session).map((v) => v.view.id))
  const views = [
    ...settings.apps.flatMap((installation) => installation.views.filter((v) => v.place === 'sessions').map((view) => ({ installation, view }))),
    ...[...deleted.values()].flatMap(({ installationId, view }) => {
      const installation = settings.apps.find((a) => a.id === installationId)
      return installation && !installation.views.some((v) => v.id === view.id) ? [{ installation, view }] : []
    })
  ]
  // A folder that is no repository any more is not the user's doing: nothing to show again.
  return views.filter(({ installation, view }) => !placed.has(view.id) && open.includes(viewPill(view.id)) && !projectProblem(session.manifest(installation.app), session.known))
}

/** The view with a project's sessions back: added to those it shows in, or, deleted since, there alone. */
export function shownAgain(installation: AppInstallation, view: AppView, project: string): AppView {
  const there = installation.views.find((v) => v.id === view.id)
  return { ...(there ?? view), projects: [...((there && viewProjects(there)) ?? []), project], project: undefined }
}

/** Removes a view from its place. From a session's own tab, that tab closes: the other sessions' say what became of theirs. */
export function removeView(installation: AppInstallation, view: AppView, sessionId?: string) {
  if (sessionId !== undefined) dispatchPills(sessionId, { type: 'close', key: viewPill(view.id) })
  saveSettings({ type: 'app.view.remove', installation: installation.id, view: view.id })
}

/** The keys of a session's open pills. */
export const openPills = (sessionId: string): readonly string[] => readPills(sessionId).order
