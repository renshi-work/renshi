import type { ReactNode } from 'react'
import type { AppInstallation, AppView } from '../../shared'
import { AddAsViewButton } from './AddAsViewButton'
import { AppHost } from '../host/AppHost'
import { AppViewMenuItems } from './AppViewMenuItems'
import { useSettings } from '@/hooks/use-settings'
import { AppSettingsGear } from '../app-settings/AppSettingsGear'
import { installationLabel, setPageMissing, viewSlot } from './app-views'

/**
 * A view of an installation in its place (its sidebar page, a session's tab): the app on the view's history, Renshi's
 * row named after the view (`named`, off in a session's tab: its pill names it), Home back to the view's saved page, no view
 * button, the gear of its app's settings, and the view's ⋯ (whose "Create a new view from this page…" opens Add view).
 * In sessions, each session has the view on its own page (`viewSlot`).
 */
export function AppViewHost({
  installation,
  view,
  session,
  leading,
  trailing,
  chrome,
  named
}: {
  installation: AppInstallation
  view: AppView
  /** The session it shows in, and that one's project. */
  session?: { id: string; project: string }
  /** Full screen: the row is the window's title bar (sidebar toggle before, window controls' room after). */
  leading?: ReactNode
  trailing?: ReactNode
  chrome?: boolean
  /** The row shows the logo and the view's name (unless the place already does: a session's tab). */
  named?: boolean
}) {
  const settings = useSettings()
  const slot = viewSlot(view, session?.id)
  return (
    <AppHost
      key={slot}
      source={{ kind: 'installation', installationId: installation.id }}
      version={installation.updatedAt ?? 0}
      path={view.path}
      slot={slot}
      sessionId={session?.id}
      project={session?.project}
      onMissing={(missing) => setPageMissing(slot, missing)}
      bar={{
        title: view.name,
        subtitle: installationLabel(settings, installation),
        home: view.path,
        actions: (
          <>
            <AddAsViewButton installation={installation} slot={slot} project={session?.project} button={false} />
            <AppSettingsGear installation={installation} slot={slot} project={session?.project} />
          </>
        ),
        menu: <AppViewMenuItems installation={installation} view={view} slot={slot} sessionId={session?.id} />,
        leading,
        trailing,
        chrome,
        named
      }}
    />
  )
}
