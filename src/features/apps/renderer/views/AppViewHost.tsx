import type { ReactNode } from 'react'
import type { AppInstallation, AppView } from '../../shared'
import { AddAsViewButton } from './AddAsViewButton'
import { AppHost } from '../host/AppHost'
import { AppViewMenuItems } from './AppViewMenuItems'
import { useSettings } from '@/hooks/use-settings'
import { installationLabel, setPageMissing } from './app-views'

/**
 * A view of an installation in its place (its sidebar page, a session's tab): the app on the view's history, Renshi's
 * row named after the view (`named`, off in a session's tab: its pill names it), Home back to the view's saved page, no view
 * button, and the view's ⋯ (whose "Create a new view from this page…" opens Add view).
 */
export function AppViewHost({
  installation,
  view,
  project,
  sessionId,
  leading,
  trailing,
  chrome,
  named
}: {
  installation: AppInstallation
  view: AppView
  /** The session's project, when it shows in a session. */
  project?: string
  sessionId?: string
  /** Full screen: the row is the window's title bar (sidebar toggle before, window controls' room after). */
  leading?: ReactNode
  trailing?: ReactNode
  chrome?: boolean
  /** The row shows the logo and the view's name (unless the place already does: a session's tab). */
  named?: boolean
}) {
  const settings = useSettings()
  return (
    <AppHost
      key={view.id}
      source={{ kind: 'installation', installationId: installation.id }}
      version={installation.updatedAt ?? 0}
      path={view.path}
      slot={view.id}
      sessionId={sessionId}
      onMissing={(missing) => setPageMissing(view.id, missing)}
      bar={{
        title: view.name,
        subtitle: installationLabel(settings, installation),
        home: view.path,
        actions: <AddAsViewButton installation={installation} slot={view.id} project={project} button={false} />,
        menu: <AppViewMenuItems installation={installation} view={view} slot={view.id} />,
        leading,
        trailing,
        chrome,
        named
      }}
    />
  )
}
