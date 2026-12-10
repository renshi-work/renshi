import { AppLogo } from '../AppLogo'
import { useAppIcon } from '../use-app-icons'
import type { AppInstallation } from '../../shared'

/** A view's app logo at the sidebar's size, for a list outside the feature that names views (the sidebar's search). */
export function AppViewLogo({ installation, className }: { installation: AppInstallation; className?: string }) {
  const icon = useAppIcon(installation.app)
  return <AppLogo icon={icon} name={installation.name} className={className} />
}
