import { sessionsOnly, viewInProject, type AppInstallation, type AppManifest } from '../../shared'
import { renshiProjects } from '../runtime/app-runtime'
import { viewPill } from '../pages/app-pages'
import { appViewActions, type AppOpenedFrom } from '../views/app-views'
import { dispatchPills } from '@/workspace/pills'

/**
 * Where an app just installed shows: at its settings page when it must be filled in first; its sidebar view; its tab in
 * the session it was installed from; else, for an app in sessions only, its page in Settings, and for any other the app
 * full screen (`from`: what its Back goes to).
 */
export function showInstalled(installation: AppInstallation, manifest: AppManifest, { from, session }: { from?: AppOpenedFrom; session?: { id: string; project: string } }) {
  const actions = appViewActions()
  const [view] = installation.views
  if (sessionsOnly(manifest)) {
    const known = renshiProjects.get().find((p) => p.path === session?.project)
    if (session && view && viewInProject(view, session.project, manifest, known)) dispatchPills(session.id, { type: 'open', key: viewPill(view.id) })
    else actions?.settings(installation.id, manifest.setup ? 'tab:settings' : undefined)
    return
  }
  if (manifest.setup) return actions?.open(installation.id, '/settings', from)
  if (view?.place === 'sidebar') return actions?.openView(installation.id, view)
  actions?.open(installation.id, undefined, from)
}
