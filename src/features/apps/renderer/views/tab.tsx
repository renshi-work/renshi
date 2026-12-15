import type { DynamicWorkspaceTabs } from '@/workspace/tab-entry'
import { appPageSeen, appPageUnseen } from '../pages/app-pages'
import { placedViews, startRenaming } from './app-views'
import { AppViewHost } from './AppViewHost'
import { AppViewLabel, AppViewMark } from './AppViewPill'
import { AppViewPlaceMenuItems } from './AppViewPlaceMenuItems'

/**
 * The views placed in a session's workspace (this project's sessions or every session's): one pill each once opened,
 * `app:<view id>`. Double-click or F2 renames it in place; right-click has Rename, Remove from ‹place› and App settings.
 * It carries a dot once the agent asked for the item it is on while the workspace was hidden.
 */
export const appViewTabs: DynamicWorkspaceTabs = {
  tabs: ({ id: sessionId, project, settings }) =>
    placedViews(settings, 'sessions', project).map(({ installation, view }) => ({
      value: `app:${view.id}`,
      name: view.name,
      app: installation.name,
      icon: (shown) => <AppViewMark installation={installation} shown={shown} />,
      label: () => <AppViewLabel installation={installation} view={view} />,
      menu: () => <AppViewPlaceMenuItems installation={installation} view={view} menu="context" />,
      rename: () => startRenaming(view.id),
      dot: () => (appPageUnseen(sessionId, `app:${view.id}`) ? 'new' : null),
      onShown: () => appPageSeen(sessionId, `app:${view.id}`),
      panel: () => <AppViewHost installation={installation} view={view} project={project} named={false} />
    }))
}
