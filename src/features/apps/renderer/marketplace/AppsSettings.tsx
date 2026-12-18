import { useEffect, useState } from 'react'
import { PlusIcon, SearchIcon, TriangleAlertIcon } from 'lucide-react'
import type { AppListing } from '../../shared'
import { Alert, AlertAction, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { AddFromLinkDialog } from './AddFromLinkDialog'
import { AppCard } from './AppCard'
import { InstallAppDialog } from '../install/InstallAppDialog'
import { showInstalled } from '../install/after-install'
import { MarketplaceMenu } from './MarketplaceMenu'
import { useAppRepositories, useApps, useUpdatedApps } from '../use-apps'
import { useSettings } from '@/hooks/use-settings'
import { appViewActions } from '../views/app-views'
import { appPage, FROM_MARKETPLACE, listingPage, type SettingsPageId } from '@/settings/page-ids'
import { appsClient } from '../client'
import { report } from '@/lib/report'

/**
 * The Marketplace, the first page of Settings → Apps: one list of cards, the apps with an update first, then the
 * installed ones, then the rest, wherever they come from. A card opens the app's page.
 */
export function AppsSettings({ onNavigate }: { onNavigate: (page: SettingsPageId, target?: string) => void }) {
  const settings = useSettings()
  const apps = useApps()
  const repositories = useAppRepositories()
  const updated = useUpdatedApps()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [installing, setInstalling] = useState<string | null>(null)

  useEffect(() => {
    void appsClient.checkUpdates().catch(() => {})
  }, [])

  const installations = (app: AppListing) => settings.apps.filter((i) => i.app === app.id)
  // One just updated keeps its place while it says so.
  const rank = (app: AppListing) => (!installations(app).length ? 2 : app.update || updated.includes(app.id) ? 0 : 1)
  const words = query.trim().toLowerCase()
  const shown = (apps ?? [])
    .filter((a) => !words || `${a.manifest.name} ${a.manifest.description ?? ''}`.toLowerCase().includes(words))
    .sort((a, b) => rank(a) - rank(b))
  const removeRepository = (id: string) => report(appsClient.removeRepository(id), 'Could not stop following the repository')

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-8 pt-8 pb-16">
      <div id="setting-all-apps" className="flex items-center gap-2">
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">Marketplace</h1>
        <InputGroup className="w-48">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput placeholder="Search apps" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
        <Button variant="outline" onClick={() => setAdding(true)}>
          Add from link
        </Button>
        <Button onClick={() => appViewActions()?.build()}>
          <PlusIcon data-icon="inline-start" />
          Create app
        </Button>
        {repositories.length > 0 && <MarketplaceMenu repositories={repositories} onRemove={removeRepository} />}
      </div>
      {repositories
        .filter((r) => r.lost)
        .map((r) => (
          <Alert key={r.id} className="has-data-[slot=alert-action]:pr-24">
            <TriangleAlertIcon className="text-warning" />
            <AlertTitle>The apps from {r.name} no longer get updates: the link is gone, or you lost access.</AlertTitle>
            <AlertAction>
              <Button size="xs" variant="outline" onClick={() => removeRepository(r.id)}>
                Remove
              </Button>
            </AlertAction>
          </Alert>
        ))}
      {shown.length > 0 && (
        <div className="flex flex-col gap-3">
          {shown.map((app) => {
            const installed = installations(app)
            return (
              <AppCard
                key={app.id}
                app={app}
                installed={installed.length}
                updated={updated.includes(app.id)}
                onOpen={() => onNavigate(installed.length ? appPage(installed[0].id) : listingPage(app.id), FROM_MARKETPLACE)}
                onInstall={() => setInstalling(app.id)}
              />
            )
          })}
        </div>
      )}
      {apps && shown.length === 0 && <p className="text-sm text-muted-foreground">{words ? 'No app matches.' : 'No apps yet.'}</p>}
      <AddFromLinkDialog open={adding} onOpenChange={setAdding} />
      <InstallAppDialog
        key={installing ?? ''}
        appId={installing}
        open={!!installing}
        onOpenChange={(next) => !next && setInstalling(null)}
        onInstalled={(installation, manifest) => showInstalled(installation, manifest, { from: 'apps' })}
      />
    </div>
  )
}
