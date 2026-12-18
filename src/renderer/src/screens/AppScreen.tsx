import { useEffect, useRef, useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { AddAsViewButton, AppHost, AppViewMenuItems, viewHistory, type AppOpenedFrom } from '../../../features/apps/renderer'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { useSettings } from '@/hooks/use-settings'

/**
 * An installation full screen at its home, not as a view (just installed, or Open in the
 * Marketplace or on its Settings page): Home goes to the app's start page. Opened from
 * Settings or Notifications, the bar starts with a labelled button back there ("Back to Marketplace"), there until the user goes elsewhere, and has an "Add as view" button (⋯ = App
 * settings); otherwise ⋯ has "Create a new view from this page…" and App settings.
 */
export function AppScreen({
  installation,
  path,
  from,
  opened,
  onBack,
  onGone
}: {
  installation: string
  path?: string
  from?: AppOpenedFrom
  /** Changes each time the screen is asked for (`showApp`): asked again at the same page while it shows another, it goes back there. */
  opened?: object
  onBack: (to: AppOpenedFrom) => void
  onGone: () => void
}) {
  const settings = useSettings()
  const found = settings.apps?.find((a) => a.id === installation)
  // Uninstalled while it shows: away. (Just installed, the settings may not have arrived yet: wait for it.)
  const [seen, setSeen] = useState(false)
  if (found && !seen) setSeen(true)
  useEffect(() => {
    if (seen && !found) onGone()
  }, [seen, found, onGone])
  const slot = `home:${installation}`
  const fromSettings = !!from && from !== 'notification-center'
  // Opened at a page (an app's setup at first run, a link of a page in Notifications): there, even when it was open
  // elsewhere before, with Back to that. Before the host mounts: a prepared frame starts its router at once, on this history.
  useState(() => path && viewHistory(slot, path).reopen(path))
  const openedFirst = useRef(opened)
  useEffect(() => {
    if (!path || opened === openedFirst.current) return
    openedFirst.current = undefined
    const history = viewHistory(slot, path)
    if (history.snapshot().path !== path) history.goTo(path)
  }, [opened, slot, path])
  if (!found) return null
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <AppHost
        key={found.id}
        source={{ kind: 'installation', installationId: found.id }}
        version={found.updatedAt ?? 0}
        slot={slot}
        path={path}
        bar={{
          title: found.name,
          // The app's start page, even when it opened at its setup page.
          home: '/',
          // From Settings or the Marketplace (the trip to add views) Add as view is a button; else it is in ⋯.
          actions: <AddAsViewButton installation={found} slot={slot} button={fromSettings} />,
          menu: <AppViewMenuItems installation={found} slot={slot} create={!fromSettings} />,
          chrome: true,
          leading: (
            <>
              <SidebarToggle />
              {from && (
                <Button variant="outline" size="xs" className="mr-2 app-no-drag" onClick={() => onBack(from)}>
                  <ArrowLeftIcon data-icon="inline-start" />
                  {from === 'notification-center' ? 'Back to Notifications' : from === 'apps' ? 'Back to Marketplace' : 'Back to Settings'}
                </Button>
              )}
            </>
          ),
          trailing: <TitleBarSpacer />
        }}
      />
    </div>
  )
}
