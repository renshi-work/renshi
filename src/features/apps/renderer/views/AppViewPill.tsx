import { AppLogo } from '../AppLogo'
import { useApp } from '../use-apps'
import { viewDef, type AppInstallation, type AppView } from '../../shared'
import { NamedIcon } from '@/components/NamedIcon'
import { ViewNameInput } from './ViewNameInput'
import { useRenaming } from './app-views'
import { cn } from '@/lib/utils'

/**
 * A view's mark in a session's workspace (its pill, the launcher, the + menu): the icon its app gives that page
 * (`AppViewDef.icon`), else the app's logo, greyed out like the icons beside it, in full colour on the pill shown.
 */
export function AppViewMark({ installation, view, shown = false }: { installation: AppInstallation; view?: AppView; shown?: boolean }) {
  const app = useApp(installation.app)
  const logo = <AppLogo icon={app?.icon} name={installation.name} size="xs" muted={!shown} />
  const icon = view && viewDef(app?.manifest, view.path)?.icon
  return icon ? <NamedIcon name={icon} fallback={logo} /> : logo
}

/**
 * A view's name on its pill, or the field renaming it in place (double-click, F2 or Rename), over the name and the × as
 * on a browser's (`WorkspacePills`).
 */
export function AppViewLabel({ installation, view }: { installation: AppInstallation; view: AppView }) {
  const renaming = useRenaming() === view.id
  return (
    <>
      <span className={cn('max-w-32 truncate', renaming && 'invisible min-w-24')}>{view.name}</span>
      {renaming && (
        <span className="absolute inset-y-0 right-0 -left-0.5 flex">
          {/* eslint-disable-next-line shadcn/no-restyle -- Written over the pill's own name, at its size. */}
          <ViewNameInput installation={installation.id} view={view} className="h-5 rounded-sm border-0 bg-background px-0.5 text-xs ring-1 ring-ring focus-visible:ring-1 focus-visible:ring-ring md:text-xs" />
        </span>
      )}
    </>
  )
}
