import { useEffect, useState } from 'react'
import { notificationsClient, usePreviewNotifications } from '../../../notifications/renderer'
import { appFields, appKey, previewInstallation, runningServers, settingValues, type AppSource } from '../../shared'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { AddAsViewButton } from '../views/AddAsViewButton'
import { AppHost } from '../host/AppHost'
import { AppSettingsCards } from '../app-settings/AppSettingsCards'
import { AppToolsTab } from '../connector/AppToolsTab'
import { ChangeAppKeyDialog } from './ChangeAppKeyDialog'
import { NO_PLACE, PreviewAlerts, PreviewNotifications, PreviewRefresh, type PreviewNotificationsPlace } from './PreviewNotifications'
import { onPreviewTabRequest, takePreviewTabRequest } from './preview-tab-requests'
import { viewHistory } from '../views/app-views'
import { AppSkills } from '../skills/AppSkills'
import { useSourceSkills } from '../skills/use-source-skills'
import { usePreviewApp } from './use-preview-app'
import { useSettings } from '@/hooks/use-settings'
import { appKeyState } from '../apps'
import { agentArtifactsClient, appsClient } from '../client'

type PreviewTab = 'preview' | 'notifications' | 'alerts' | 'settings' | 'tools' | 'skills'
/** The tab each app being built showed last; none yet: an app with `setup` opens on Settings, as an installation does. */
const TAB_KEY = (source: AppSource) => `renshi:preview-tab:${appKey(source)}`
/** The Tools tab was called Connector. */
const lastTab = (source: AppSource) => {
  const saved = localStorage.getItem(TAB_KEY(source))
  return (saved === 'connector' ? 'tools' : saved) as PreviewTab | null
}

/**
 * An app being built, running in its session's Artifacts tab. Like the installed app's page, it gets a tab row when it
 * has more than pages: Preview · Notifications and Alerts (when its server.ts reports notifications: the list its check
 * brings, and what each kind would do; `PreviewNotifications`) · Settings (the fields Renshi draws, the preview's own, or its `/settings` on the preview's data) ·
 * Tools (its MCP servers, signed in with the key entered while building: their tools and the Allow / Ask / Off of each) ·
 * Skills (what it brings, which this session's chats have already; one opened fills the pane). Once installed ("Install" in the artifact's header), it runs as the installation made from it, and its row
 * offers Add as view.
 */
export function AppPreview({ sessionId, artifactId, version }: { sessionId: string; artifactId: string; version: number | string }) {
  const settings = useSettings()
  const source = { kind: 'artifact' as const, sessionId, artifactId }
  const installed = previewInstallation(settings, source)
  const preview = usePreviewApp(sessionId, artifactId, version)
  const manifest = preview?.manifest
  const brought = useSourceSkills(source, version)
  const [skill, setSkill] = useState<string | null>(null)
  const [tab, setTab] = useState<PreviewTab | null>(() => takePreviewTabRequest(artifactId) ?? lastTab(source))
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
    ...(manifest?.settings || appFields(manifest ?? undefined).length ? (['settings'] as const) : []),
    ...(runningServers(manifest ?? undefined).length ? (['tools'] as const) : []),
    ...(brought ? (['skills'] as const) : [])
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
          {tabs.includes('tools') && <TabsTrigger value="tools">Tools</TabsTrigger>}
          {brought && <TabsTrigger value="skills">Skills</TabsTrigger>}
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
          {manifest.fields?.length ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-3xl p-4">
                {/* The preview's own: trying another value changes nothing installed. */}
                <AppSettingsCards manifest={manifest} of={{ source, holderId, values: settingValues(settings, source) }} />
              </div>
            </div>
          ) : (
            <>
              {/* Renshi's own for it ("Writing help") above the app's settings page. */}
              {manifest.write && (
                <div className="mx-auto w-full max-w-3xl shrink-0 p-4">
                  <AppSettingsCards manifest={manifest} of={{ source, holderId, values: settingValues(settings, source) }} />
                </div>
              )}
              <AppHost source={source} version={runs} path="/settings" bar={{ hidden: true }} />
            </>
          )}
        </TabsContent>
      )}
      {tabs.includes('tools') && (
        <TabsContent value="tools" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl p-4">
            <AppToolsTab holder={preview.holder} manifest={manifest} onAddKey={() => setAdding(true)} />
          </div>
        </TabsContent>
      )}
      {brought && (
        <TabsContent value="skills" className="min-h-0 flex-1 overflow-y-auto">
          {/* One opened covers the artifact's header too (the pane is ArtifactsPanel's `relative`). */}
          <div className={skill ? 'absolute inset-0 z-10 overflow-y-auto bg-background' : 'mx-auto w-full max-w-3xl p-4'}>
            <AppSkills found={brought} open={skill} onOpen={setSkill} back={installed?.name ?? manifest.name} preview />
          </div>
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
