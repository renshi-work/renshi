import { AppLogo } from '../AppLogo'
import { useAppIcon } from '../use-app-icons'
import type { AppInstallation, AppView } from '../../shared'
import { ViewNameInput } from './ViewNameInput'
import { useRenaming } from './app-views'

/**
 * A view's mark in a session's workspace (its pill, the launcher, the + menu): its app's logo, greyed out like the
 * icons beside it, in full colour on the pill shown.
 */
export function AppViewMark({ installation, shown = false }: { installation: AppInstallation; shown?: boolean }) {
  const icon = useAppIcon(installation.app)
  return <AppLogo icon={icon} name={installation.name} size="xs" muted={!shown} />
}

/** A view's name on its pill, or the field renaming it in place (double-click, F2 or Rename). */
export function AppViewLabel({ installation, view }: { installation: AppInstallation; view: AppView }) {
  if (useRenaming() === view.id) return <ViewNameInput installation={installation.id} view={view} className="h-5 w-28 text-xs" />
  return <span className="max-w-32 truncate">{view.name}</span>
}
