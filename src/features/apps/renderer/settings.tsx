import { StoreIcon } from 'lucide-react'
import type { SettingsPageGroupEntry } from '@/settings/page-entry'
import { useSettings } from '@/hooks/use-settings'
import { appPage } from '@/settings/page-ids'
import { cn } from '@/lib/utils'
import { AppLogo } from './AppLogo'
import { AppPage } from './marketplace/AppPage'
import { AppsSettings } from './marketplace/AppsSettings'
import { useAppIcons } from './use-app-icons'
import { settingTarget } from './app-settings/AppSettingsCards'
import { appListing, useApps } from './use-apps'
import { useEnterAgain } from '../../vqa-import/renderer'
import { appFields, installationKeysProblem } from '../shared'

/** Settings → Apps: the Marketplace (`apps`, an app not installed `marketplace:<id>`), then one page per installation (`app:<id>`). */
export const appsSettingsGroup: SettingsPageGroupEntry = {
  label: 'Apps',
  owns: (page) => page === 'apps' || page.startsWith('app:') || page.startsWith('marketplace:'),
  pageLabel: (page) => (page === 'apps' ? 'Marketplace' : 'App'),
  searchRows: (settings) =>
    settings.apps.flatMap((a) => {
      const listing = appListing(a.app)
      return [
        { id: 'app-page', page: appPage(a.id), label: a.name, keywords: 'app installed' },
        // The settings Renshi draws for it, each by its own name ("Writing help" too, for an app with `write`).
        ...appFields(listing?.manifest).map((field) => ({
          id: settingTarget(field.id),
          page: appPage(a.id),
          pageName: a.name,
          label: field.label,
          description: field.description,
          icon: <AppLogo icon={listing?.icon} name={a.name} size="md" />
        }))
      ]
    }),
  Items: function AppsSettingsItems({ page, item }) {
    const settings = useSettings()
    const appIcons = useAppIcons()
    const apps = useApps()
    const enterAgain = useEnterAgain()
    // One that does not work here says so on the app's page: nothing to take until the next.
    const outdated = new Set(apps?.filter((a) => a.update && !a.updateFailed && settings.apps.some((i) => i.app === a.id)).map((a) => a.id))
    return (
      <>
        {item({
          id: 'apps',
          label: 'Marketplace',
          icon: <StoreIcon />,
          badge: outdated.size > 0 && <StatusMark label="An update is available" className="bg-info" />,
          active: page === 'apps' || page.startsWith('marketplace:')
        })}
        {settings.apps.map((a) => {
          // A key the service no longer accepts, or one the app asks for since an update, on any of its accounts (a
          // mailbox after the first too); else an update to take.
          const problem = installationKeysProblem(a, apps?.find((app) => app.id === a.app)?.manifest)
          return item({
            id: appPage(a.id),
            label: a.name,
            icon: <AppLogo icon={appIcons[a.app]} name={a.name} />,
            badge: enterAgain.app(a.id) ? (
              <StatusMark label="A key to enter again" className="bg-warning" />
            ) : problem === 'refused' ? (
              <StatusMark label="A key is not accepted" className="bg-warning" />
            ) : problem === 'missing' ? (
              <StatusMark label="A key is missing" className="bg-warning" />
            ) : (
              outdated.has(a.app) && <StatusMark label="An update is available" className="bg-info" />
            )
          })
        })}
      </>
    )
  },
  Page: function AppsSettingsPage({ page, target, onNavigate }) {
    if (page === 'apps') return <AppsSettings onNavigate={onNavigate} />
    if (page.startsWith('app:')) return <AppPage key={page} installationId={page.slice('app:'.length)} target={target} onNavigate={onNavigate} />
    return <AppPage key={page} appId={page.slice('marketplace:'.length)} target={target} onNavigate={onNavigate} />
  }
}

function StatusMark({ label, className }: { label: string; className: string }) {
  return <span aria-label={label} className={cn('size-1.5 rounded-full', className)} />
}
