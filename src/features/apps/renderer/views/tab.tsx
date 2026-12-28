import type { DynamicWorkspaceTabs } from '@/workspace/tab-entry'
import { renshiProjects } from '../runtime/app-runtime'
import { appManifest, onAppsChange } from '../use-apps'
import { placedViews, startRenaming, unavailableViews, type ViewSession } from './app-views'
import { AppViewHost } from './AppViewHost'
import { AppViewLabel, AppViewMark } from './AppViewPill'
import { AppViewPlaceMenuItems } from './AppViewPlaceMenuItems'
import { viewPill } from '../pages/app-pages'
import { openPills, removedViews, watchRemovedViews } from './removed-views'
import { RemovedView } from './RemovedView'
import { isLeaving, onLeavingChange } from './draft-move'

let version = 0

/**
 * The views placed in a session's workspace (this project's sessions or every session's): one pill each once opened,
 * `app:<view id>`. Double-click or F2 renames it in place; right-click has Rename, Remove from Sessions and App settings.
 * One removed from the project while its tab was open keeps it until it is closed (`RemovedView`), listed nowhere. One
 * whose app needs what this project is not (a Git repository) is only a greyed row of the palette, saying so.
 */
export const appViewTabs: DynamicWorkspaceTabs = {
  // What an app allows comes with the apps, a folder becoming a Git repository with the projects.
  subscribe: (listener) => {
    watchRemovedViews()
    const changed = () => {
      version++
      listener()
    }
    const offs = [onAppsChange(changed), renshiProjects.subscribe(changed), onLeavingChange(changed)]
    return () => offs.forEach((off) => off())
  },
  version: () => version,
  tabs: ({ id: sessionId, project, settings }) => {
    const session: ViewSession = { project, known: renshiProjects.get().find((p) => p.path === project), manifest: appManifest }
    return [
      ...placedViews(settings, session).map(({ installation, view }) => ({
        value: viewPill(view.id),
        name: view.name,
        app: installation.name,
        description: appManifest(installation.app)?.description,
        ...(appManifest(installation.app)?.session && { needsSession: true }),
        icon: (shown?: boolean) => <AppViewMark installation={installation} view={view} shown={shown} />,
        label: () => <AppViewLabel installation={installation} view={view} />,
        menu: () => <AppViewPlaceMenuItems installation={installation} view={view} sessionId={sessionId} menu="context" />,
        rename: () => startRenaming(view.id),
        panel: () => <AppViewHost installation={installation} view={view} session={{ id: sessionId, project }} named={false} />
      })),
      // A view leaving the new session page as it moves is not removed: its pill closes once the move went through.
      ...removedViews(settings, session, openPills(sessionId))
        .filter(({ view }) => !isLeaving(sessionId, view.id))
        .map(({ installation, view }) => ({
          value: viewPill(view.id),
          name: view.name,
          app: installation.name,
          unlisted: true,
          icon: (shown?: boolean) => <AppViewMark installation={installation} view={view} shown={shown} />,
          label: () => <span className="max-w-32 truncate">{view.name}</span>,
          menu: () => null,
          panel: () => <RemovedView installation={installation} view={view} project={project} />
        })),
      ...unavailableViews(settings, session).map(({ installation, view, why }) => ({
        value: `app:off:${view.id}`,
        name: view.name,
        app: installation.name,
        description: appManifest(installation.app)?.description,
        unavailable: why,
        icon: () => <AppViewMark installation={installation} view={view} />,
        label: () => <span className="max-w-32 truncate">{view.name}</span>,
        menu: () => null,
        panel: () => null
      }))
    ]
  }
}
