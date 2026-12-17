import { useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { AppLogo } from '../AppLogo'
import { InstallAppDialog } from '../install/InstallAppDialog'
import { useApp } from '../use-apps'
import type { AppPage } from './app-pages'

type Absent = NonNullable<AppPage['absent']>

/** The tab's mark: the app's logo when Renshi still lists the app, else its initial. */
export function AbsentAppMark({ absent, shown }: { absent: Absent; shown?: boolean }) {
  const app = useApp(absent.app)
  return <AppLogo icon={app?.icon} name={absent.appName} size="xs" muted={!shown} />
}

/** What it says: "Batch 4 is kept in this session. Install Testing to see it." */
export function absentAppLine({ appName, kept }: Absent, installable: boolean): string {
  const keeps = kept ? `${kept} is kept in this session.` : 'What it saved is kept.'
  return installable ? `${keeps} Install ${appName} to see it.` : keeps
}

/**
 * The tab of an item whose app is not installed (any more): what the session keeps of it, and Install, the dialog any
 * app's Install opens. Once installed the tab is the item's page (`pageInstallation`). An app Renshi no longer lists
 * cannot be installed from here: the item's page on the web is then the way, when it has one.
 */
export function AbsentAppPage({ absent, url }: { absent: Absent; url?: string }) {
  const app = useApp(absent.app)
  const [installing, setInstalling] = useState(false)
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <AppLogo icon={app?.icon} name={absent.appName} size="lg" />
        </EmptyMedia>
        <EmptyTitle>{absent.appName} is not installed</EmptyTitle>
        <EmptyDescription>{absentAppLine(absent, !!app)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        {app && (
          <Button variant="outline" size="sm" onClick={() => setInstalling(true)}>
            Install
          </Button>
        )}
        {url && (
          <Button variant="ghost" size="sm" onClick={() => report(systemClient.openExternal(url), 'Could not open the link')}>
            Open on the web
          </Button>
        )}
      </EmptyContent>
      {app && <InstallAppDialog key={String(installing)} appId={installing ? app.id : null} open={installing} onOpenChange={setInstalling} onInstalled={() => {}} />}
    </Empty>
  )
}
