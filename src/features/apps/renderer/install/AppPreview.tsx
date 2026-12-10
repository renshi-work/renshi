import { useEffect, useState } from 'react'
import { notificationsClient, usePreviewNotifications } from '../../../notifications/renderer'
import { PROVIDER_IDS, AGENT_NAMES, providerUsable } from '../../../agents/shared'
import { appKey, previewInstallation, type AgentConnectors, type AppSource } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { AddAsViewButton } from '../views/AddAsViewButton'
import { AppHost } from '../host/AppHost'
import { AppConnectorTools } from '../connector/AppConnectorTools'
import { ChangeAppKeyDialog } from './ChangeAppKeyDialog'
import { NO_PLACE, PreviewAlerts, PreviewNotifications, PreviewRefresh, type PreviewNotificationsPlace } from './PreviewNotifications'
import { onPreviewTabRequest, takePreviewTabRequest } from './preview-tab-requests'
import { viewHistory } from '../views/app-views'
import { usePreviewApp, type PreviewApp } from './use-preview-app'
import { useProviders } from '../../../agents/renderer'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { appKeyState, keyWithArticle } from '../apps'
import { agentArtifactsClient, appsClient } from '../client'
import { ignore, report } from '@/lib/report'

type PreviewTab = 'preview' | 'notifications' | 'alerts' | 'settings' | 'connector'
/** The tab each app being built showed last; none yet: an app with `setup` opens on Settings, as an installation does. */
const TAB_KEY = (source: AppSource) => `renshi:preview-tab:${appKey(source)}`

/**
 * An app being built, running in its session's Artifacts tab. Like the installed app's page, it gets a tab row when it
 * has more than pages: Preview · Notifications and Alerts (when its server.ts reports notifications: the list its check
 * brings, and what each kind would do; `PreviewNotifications`) · Settings (its `/settings`, on the preview's data) ·
 * Connector (its vendor's MCP server, signed in with the key entered while building: the tools and their Allow / Ask /
 * Off). Once installed ("Install" in the artifact's header), it runs as the installation made from it, and its row
 * offers Add as view.
 */
export function AppPreview({ sessionId, artifactId, version }: { sessionId: string; artifactId: string; version: number | string }) {
  const settings = useSettings()
  const source = { kind: 'artifact' as const, sessionId, artifactId }
  const installed = previewInstallation(settings, source)
  const preview = usePreviewApp(sessionId, artifactId, version)
  const manifest = preview?.manifest
  const [tab, setTab] = useState<PreviewTab | null>(() => takePreviewTabRequest(artifactId) ?? (localStorage.getItem(TAB_KEY(source)) as PreviewTab | null))
  const [adding, setAdding] = useState(false)
  const [place, setPlace] = useState<PreviewNotificationsPlace>(NO_PLACE)
  const holderId = appKey(source)
  const reports = !!usePreviewNotifications(holderId).app
  const showing = tab === 'notifications'
  // The user's Allow at check_app (server.ts with all of Node) is a new run: the page renders afresh, its report too.
  const runs = settings.appPreviews?.[holderId]?.allowed ? `${version}:allowed` : version

  // The previews' notifications center follows this preview while its pane is up: its server.ts read at each version,
  // checked while its Notifications tab shows.
  useEffect(() => {
    appsClient.watchPreviewNotifications(holderId, String(version), showing)
  }, [holderId, version, showing])
  useEffect(() => () => appsClient.watchPreviewNotifications(holderId, null, false), [holderId])

  // A chip in the agent's answer, or a banner of this app clicked: its Notifications tab, on that one.
  useEffect(
    () =>
      onPreviewTabRequest((id, asked) => {
        if (id !== artifactId) return
        takePreviewTabRequest(id)
        setTab(asked)
      }),
    [artifactId]
  )
  useEffect(
    () =>
      notificationsClient.on('previewOpened', ({ id }) => {
        if (!id.startsWith(`${holderId}:`)) return
        setTab('notifications')
        setPlace({ ...NO_PLACE, selected: id })
      }),
    [holderId]
  )

  // check_app renders the app: the Preview tab comes forward (the app only reports while it shows).
  useEffect(
    () =>
      agentArtifactsClient.on('show', (e) => {
        if (e.sessionId === sessionId && e.artifactId === artifactId) setTab('preview')
      }),
    [sessionId, artifactId]
  )

  const host = (
    <AppHost
      source={source}
      version={runs}
      slot={appKey(source)}
      bar={{ actions: installed && <AddAsViewButton installation={installed} slot={appKey(source)} /> }}
    />
  )
  const tabs: PreviewTab[] = [
    'preview',
    ...(reports ? (['notifications', 'alerts'] as const) : []),
    ...(manifest?.settings ? (['settings'] as const) : []),
    ...(manifest?.mcp ? (['connector'] as const) : [])
  ]
  if (!preview || !manifest || tabs.length < 2) return host
  const shown: PreviewTab = tab && tabs.includes(tab) ? tab : !tab && manifest.setup && tabs.includes('settings') ? 'settings' : 'preview'
  const pick = (next: PreviewTab) => {
    setTab(next)
    localStorage.setItem(TAB_KEY(source), next)
  }
  /** Open in Preview: the Preview tab, on that page. */
  const openInPreview = (path: string) => {
    viewHistory(holderId, path).goTo(path)
    pick('preview')
  }

  return (
    <Tabs value={shown} onValueChange={(v) => pick(v as PreviewTab)} className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="flex shrink-0 items-center gap-2 border-b px-3">
        <TabsList variant="line">
          <TabsTrigger value="preview">Preview</TabsTrigger>
          {tabs.includes('notifications') && <TabsTrigger value="notifications">Notifications</TabsTrigger>}
          {tabs.includes('alerts') && <TabsTrigger value="alerts">Alerts</TabsTrigger>}
          {tabs.includes('settings') && <TabsTrigger value="settings">Settings</TabsTrigger>}
          {tabs.includes('connector') && <TabsTrigger value="connector">Connector</TabsTrigger>}
        </TabsList>
        {shown === 'notifications' && !appKeyState(manifest.keys ?? [], preview.holder).missing && (
          <div className="ml-auto">
            <PreviewRefresh holderId={holderId} />
          </div>
        )}
      </div>
      <TabsContent value="preview" className="flex min-h-0 flex-1 flex-col">
        {host}
      </TabsContent>
      {tabs.includes('notifications') && (
        <TabsContent value="notifications" className="flex min-h-0 flex-1 flex-col">
          <PreviewNotifications
            preview={preview}
            version={version}
            place={place}
            setPlace={(patch) => setPlace((before) => ({ ...before, ...patch }))}
            onAddKey={() => setAdding(true)}
            onOpenInPreview={openInPreview}
          />
        </TabsContent>
      )}
      {tabs.includes('alerts') && (
        <TabsContent value="alerts" className="min-h-0 flex-1 overflow-y-auto">
          <PreviewAlerts preview={preview} />
        </TabsContent>
      )}
      {tabs.includes('settings') && (
        <TabsContent value="settings" className="flex min-h-0 flex-1 flex-col">
          <AppHost source={source} version={runs} path="/settings" bar={{ hidden: true }} />
        </TabsContent>
      )}
      {tabs.includes('connector') && (
        <TabsContent value="connector" className="min-h-0 flex-1 overflow-y-auto">
          <PreviewConnector preview={preview} onAddKey={() => setAdding(true)} />
        </TabsContent>
      )}
      {adding && (
        <ChangeAppKeyDialog
          of={source}
          holderId={preview.holder.id}
          defs={manifest.keys ?? []}
          open
          onOpenChange={setAdding}
        />
      )}
    </Tabs>
  )
}

/**
 * The Connector tab of an app being built: the installed page's tools block, on the preview's connector (the
 * installation's once installed). Before the key is entered it says so with Add key; which connector each agent uses
 * stays on the installed page (here the default: an agent with its own connector to the service keeps it).
 */
function PreviewConnector({ preview, onAddKey }: { preview: PreviewApp; onAddKey: () => void }) {
  const { holder, manifest } = preview
  const providers = useProviders()
  const service = manifest?.name ?? 'the service'
  const keys = manifest?.keys ?? []
  const { refused, missing } = appKeyState(keys, holder)
  const [own, setOwn] = useState<AgentConnectors>({})
  const [refreshing, setRefreshing] = useState(false)
  // Read once: the tools added since the tab was last opened stay New while it shows.
  const [seenAt] = useState(() => holder.connector?.seenAt ?? 0)
  const listed = !!holder.connector

  const retry = () => {
    setRefreshing(true)
    report(appsClient.refreshConnector(holder.id).finally(() => setRefreshing(false)), 'Could not refresh the connector')
  }

  useEffect(() => {
    let live = true
    void appsClient.agentConnectors(holder.id).then((found) => live && setOwn(found)).catch(ignore)
    saveSettings({ type: 'app.connector.seen', installation: holder.id })
    return () => {
      live = false
    }
  }, [holder.id])

  // Every key is in and nothing was listed yet (no check_app since): connect now ("Connecting…" until it answers).
  useEffect(() => {
    if (!missing && !listed) void appsClient.refreshConnector(holder.id).catch(ignore)
  }, [holder.id, missing, listed])

  if (missing) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm">
        <span>Add {keyWithArticle(missing)} to connect</span>
        <Button variant="outline" size="xs" onClick={onAddKey}>
          Add key
        </Button>
      </div>
    )
  }
  const keeping = PROVIDER_IDS.filter((p) => providerUsable(providers, p) && own[p] && (holder.connector?.agents?.[p] ?? 'own') === 'own')
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4">
      {keeping.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {keeping.map((p) => AGENT_NAMES[p]).join(' and ')} {keeping.length > 1 ? 'keep their' : 'keeps its'} own {service} connector
        </p>
      )}
      <AppConnectorTools
        installation={holder}
        service={service}
        keyRefused={!!refused}
        refreshing={refreshing || !listed}
        seenAt={seenAt}
        heading={false}
        onRetry={retry}
      />
    </div>
  )
}
