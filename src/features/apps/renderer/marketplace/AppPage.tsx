import { useEffect, useState } from 'react'
import { ArrowLeftIcon, SparklesIcon, TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertAction, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { Spinner } from '@renshi/design/components/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { AppHost } from '../host/AppHost'
import { AppLogo } from '../AppLogo'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import { InstallAppDialog } from '../install/InstallAppDialog'
import { showInstalled } from '../install/after-install'
import { AppSettingsCards, settingTarget } from '../app-settings/AppSettingsCards'
import { sessionsOnly } from '../../shared'
import { AppAboutTab } from './AppAboutTab'
import { AppToolsTab } from '../connector/AppToolsTab'
import { AppHistoryTab } from './AppHistoryTab'
import { AppInstallationName } from './AppInstallationName'
import { AppPageMenu } from './AppPageMenu'
import { AppViewsTab } from './AppViewsTab'
import { AppSkills } from '../skills/AppSkills'
import { useSourceSkills } from '../skills/use-source-skills'
import { ChangeAppKeyDialog } from '../install/ChangeAppKeyDialog'
import { useAppUpdate } from '../sharing/use-app-update'
import { useApps } from '../use-apps'
import { accountsOf, appFields, holderById, runningServers } from '../../shared'
import { accountsHeading, accountsLine, accountState } from './accounts-line'
import { accountNoun, openAccountDialog } from '../install/AccountDialog'
import { useSettings } from '@/hooks/use-settings'
import { UPDATING_LINE, updateFailedLine } from '../sharing/app-updates'
import { appViewActions, CHANGE_KEY_TARGET } from '../views/app-views'
import { appKeyState, keyConnectedLine, keyRefusedLine } from '../apps'
import { appPage, FROM_MARKETPLACE, type SettingsPageId } from '@/settings/page-ids'
import { cn } from '@/lib/utils'
import { BringOverFromVqa, useEnterAgain } from '../../../vqa-import/renderer'

const TAB_LABELS = { about: 'About', views: 'Views', settings: 'Settings', tools: 'Tools', skills: 'Skills', history: 'Version history' }
type AppTab = keyof typeof TAB_LABELS
/** The tab each installation's page showed last. */
const TAB_KEY = (id: string) => `renshi:app-tab:${id}`

/** The Tools tab was called Connector. */
const renamed = (tab: string) => (tab === 'connector' ? 'tools' : tab)

/** The tab a target opens: a Marketplace card's is About; `tab:tools` (the install toast's Review), `tab:views`… name theirs. */
function targetTab(target?: string): AppTab | undefined {
  if (target === FROM_MARKETPLACE) return 'about'
  if (target?.startsWith(settingTarget(''))) return 'settings'
  const tab = renamed(target?.startsWith('tab:') ? target.slice('tab:'.length) : '')
  return tab in TAB_LABELS ? (tab as AppTab) : undefined
}

/**
 * An app's page in Settings → Apps, the same before and after it is installed. Installed (`installationId`): its name
 * (renames in place), what its key is connected to, Update when there is one, Edit with the agent for its owner, Open
 * and ⋯, then About · Views · Settings · Tools · Skills · Version history (those it has). Not installed (`appId`): Install,
 * and the tabs that need no installation. From a card it opens on About, from the sidebar on the tab it showed last.
 */
export function AppPage({
  installationId,
  appId,
  target,
  onNavigate
}: {
  installationId?: string
  appId?: string
  target?: { id: string; nonce: number }
  onNavigate: (page: SettingsPageId, target?: string) => void
}) {
  const settings = useSettings()
  const enterAgain = useEnterAgain()
  const apps = useApps()
  const installation = settings.apps.find((a) => a.id === installationId)
  const app = apps?.find((a) => a.id === (installation?.app ?? appId))
  const brought = useSourceSkills(installation ? { kind: 'installation', installationId: installation.id } : null, installation?.updatedAt)
  const [skill, setSkill] = useState<string | null>(null)
  const { update, dialog: updateDialog } = useAppUpdate(app)
  const [installing, setInstalling] = useState(false)
  // An app's `openAppSettings()` (its "Change key" button) opens on the dialog.
  const [changing, setChanging] = useState(() => !!installationId && target?.id === CHANGE_KEY_TARGET)
  const [tab, setTab] = useState<AppTab>(
    () => targetTab(target?.id) ?? (((installationId && renamed(localStorage.getItem(TAB_KEY(installationId)) ?? '')) || 'about') as AppTab)
  )
  const [seenTarget, setSeenTarget] = useState(target?.nonce)
  if (target && target.nonce !== seenTarget) {
    setSeenTarget(target.nonce)
    const next = targetTab(target.id)
    if (next) {
      setTab(next)
      setSkill(null)
    }
    if (installationId && target.id === CHANGE_KEY_TARGET) setChanging(true)
  }

  // Uninstalled, or its repository removed, while it shows: away. (Just installed, the settings may not have arrived yet.)
  const there = installationId ? !!installation : !!app
  const [seen, setSeen] = useState(false)
  if (there && !seen) setSeen(true)
  const gone = seen && !there
  useEffect(() => {
    if (gone) onNavigate('apps')
  }, [gone, onNavigate])
  if (!there) return null

  const name = app?.manifest.name ?? installation?.name ?? ''
  const installations = settings.apps.filter((a) => a.app === app?.id)
  const holder = installation && holderById(settings, installation.id)
  const keys = (installation && app?.manifest.keys) ?? []
  const { refused, refusedLine, missing, connected } = appKeyState(keys, installation ?? {})
  // A key saved by vQA that Renshi cannot read (features/vqa-import): entered again, or brought over on macOS.
  const again = !!installation && enterAgain.app(installation.id)
  // SDK 1.6: an app with several accounts says how many here; it lists them on its own settings page (Mail's mailboxes).
  const withAccounts = installation && app?.manifest.accounts ? app.manifest : undefined
  const accounts = withAccounts && installation ? accountsOf(installation) : []
  const keyLine = again
    ? 'Enter the key again'
    : withAccounts
      ? accountsLine(withAccounts, accounts.length)
      : refused
        ? (refusedLine ?? keyRefusedLine(refused, true, keys))
        : missing
          ? 'No key yet'
          : connected && keyConnectedLine(connected)
  const badKey = again || (withAccounts ? !accounts.length || accounts.some((a) => accountState(withAccounts, a).bad) : refused || missing)
  /** The header's button beside a bad key: an app with accounts adds its first. */
  const fixKey = () => (withAccounts && installation ? void openAccountDialog({ installationId: installation.id }) : setChanging(true))
  const tabs: AppTab[] = [
    ...(app ? (['about'] as const) : []),
    ...(installation ? (['views'] as const) : []),
    ...(installation && (app?.manifest.settings || appFields(app?.manifest).length) ? (['settings'] as const) : []),
    ...(installation && runningServers(app?.manifest).length ? (['tools'] as const) : []),
    ...(brought ? (['skills'] as const) : []),
    ...(app?.history.length ? (['history'] as const) : [])
  ]
  const shown = tabs.includes(tab) ? tab : tabs[0]
  const pickTab = (next: AppTab) => {
    setTab(next)
    if (installation) localStorage.setItem(TAB_KEY(installation.id), next)
  }
  const open = () => installation && appViewActions()?.open(installation.id, undefined, appPage(installation.id))
  // One of its skills, in place of the page.
  const openSkill = brought && skill !== null && <AppSkills found={brought} open={skill} onOpen={setSkill} back={installation?.name ?? name} />
  if (openSkill && shown === 'skills') return openSkill
  const fromMarketplace = !installation || target?.id === FROM_MARKETPLACE

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-8 pt-8 pb-16">
      {fromMarketplace && (
        <Button variant="ghost" size="sm" className="-mb-2 -ml-2 self-start" onClick={() => onNavigate('apps')}>
          <ArrowLeftIcon data-icon="inline-start" />
          Back to Marketplace
        </Button>
      )}
      <div className="flex w-full items-center gap-2">
        <AppLogo icon={app?.icon} name={name} size="xl" className="mr-2" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {installation ? <AppInstallationName installation={installation} /> : <h1 className="truncate text-xl font-semibold tracking-tight">{name}</h1>}
          {installation && app?.updating ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Spinner />
              <span className="truncate">{UPDATING_LINE}</span>
            </p>
          ) : keyLine ? (
            <p className="flex items-center gap-1.5 text-sm">
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', badKey ? 'bg-warning' : 'bg-success')} />
              <span className="truncate">{keyLine}</span>
              {badKey && (!withAccounts || again || !accounts.length) && (
                <Button variant="outline" size="xs" className="ml-1" onClick={again ? () => setChanging(true) : fixKey}>
                  {again ? 'Enter again' : withAccounts ? `Add ${accountNoun(withAccounts)}` : 'Change key'}
                </Button>
              )}
              {/* One of its accounts refused or missing a key: the app's settings say which, with its Change. */}
              {badKey && withAccounts && !again && accounts.length > 0 && tabs.includes('settings') && shown !== 'settings' && (
                <Button variant="outline" size="xs" className="ml-1" onClick={() => pickTab('settings')}>
                  See {accountsHeading(withAccounts).toLowerCase()}
                </Button>
              )}
              {again && <BringOverFromVqa size="xs" />}
            </p>
          ) : (
            app?.manifest.description && <p className="truncate text-sm text-muted-foreground">{app.manifest.description}</p>
          )}
        </div>
        {installation ? (
          <>
            {app?.update && (
              <Button size="sm" disabled={app.updating} onClick={update}>
                Update
              </Button>
            )}
            {app?.owner && !app.included && (
              <Button variant="outline" size="sm" onClick={() => appViewActions()?.edit(installation)}>
                <SparklesIcon data-icon="inline-start" />
                Edit with the agent
              </Button>
            )}
            {/* One that lives in sessions has nothing to open on its own. */}
            {!sessionsOnly(app?.manifest) && (
              <Button variant="outline" size="sm" onClick={open}>
                Open
              </Button>
            )}
            <AppPageMenu app={app} installation={installation} skills={brought?.skills.length ?? 0} others={installations.length > 1} onChangeKey={() => setChanging(true)} onAddAnother={() => setInstalling(true)} />
          </>
        ) : (
          <Button size="sm" onClick={() => setInstalling(true)}>
            Install
          </Button>
        )}
      </div>

      {installation && app?.updateFailed && !app.updating && (
        <Alert className="has-data-[slot=alert-action]:pr-32">
          <TriangleAlertIcon className="text-warning" />
          <AlertTitle>{updateFailedLine(app.updateFailed, settings)}</AlertTitle>
          <AlertAction>
            <CopyDetailsButton details={app.updateFailed.details} />
          </AlertAction>
        </Alert>
      )}

      <Tabs value={shown} onValueChange={(value) => pickTab(value as AppTab)} className="gap-4">
        {tabs.length > 1 && (
          <TabsList variant="line">
            {tabs.map((id) => (
              <TabsTrigger key={id} value={id}>
                {TAB_LABELS[id]}
              </TabsTrigger>
            ))}
          </TabsList>
        )}
        {app && (
          <TabsContent value="about">
            <AppAboutTab
              app={app}
              installation={installation}
              installations={installations}
              onHistory={() => pickTab('history')}
              onInstallation={(i) => onNavigate(appPage(i.id), fromMarketplace ? FROM_MARKETPLACE : 'tab:about')}
              onAddAnother={() => setInstalling(true)}
            />
          </TabsContent>
        )}
        {installation && (
          <>
            <TabsContent value="views">
              <AppViewsTab installation={installation} manifest={app?.manifest} icon={app?.icon} onAdd={open} />
            </TabsContent>
            <TabsContent value="settings" className="flex flex-col gap-4">
              {/* Renshi's cards (the app's own fields, "Writing help"), then an app's own settings page. */}
              {app && appFields(app.manifest).length > 0 && (
                <AppSettingsCards
                  manifest={app.manifest}
                  of={{ source: { kind: 'installation', installationId: installation.id }, holderId: installation.id, values: installation.settings }}
                  target={target}
                />
              )}
              {!app?.manifest.fields?.length && (
              <Card padding="none">
                <AppHost source={{ kind: 'installation', installationId: installation.id }} version={installation.updatedAt ?? 0} path="/settings" within="/settings" bar={{ hidden: true }} inScroller onLeave={(to) => appViewActions()?.open(installation.id, to, appPage(installation.id))} />
              </Card>
              )}
            </TabsContent>
            <TabsContent value="tools">
              {app && holder && <AppToolsTab holder={holder} manifest={app.manifest} agents onAddKey={() => setChanging(true)} />}
            </TabsContent>
            <TabsContent value="skills">{brought && <AppSkills found={brought} open={null} onOpen={setSkill} back={installation.name} />}</TabsContent>
          </>
        )}
        {app && (
          <TabsContent value="history">
            <AppHistoryTab app={app} installed={!!installation} />
          </TabsContent>
        )}
      </Tabs>

      {updateDialog}
      {installation && changing && keys.length > 0 && (
        <ChangeAppKeyDialog
          of={installation.app}
          holderId={installation.id}
          defs={keys}
          open
          onOpenChange={setChanging}
        />
      )}
      <InstallAppDialog
        key={String(installing)}
        appId={installing && app ? app.id : null}
        open={installing}
        onOpenChange={setInstalling}
        onInstalled={(made, manifest) => showInstalled(made, manifest, { from: appPage(made.id) })}
      />
    </div>
  )
}
