import { ChevronRightIcon } from 'lucide-react'
import { appAlerts, kindAlerts, type NotificationAlerts, type NotificationApp, type NotificationSettings } from '../shared'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { notificationsApps } from './apps'
import { NamedIcon } from '@/components/NamedIcon'
import { AlertSwitch } from './AlertSwitch'
import { saveSettings } from '@/hooks/use-settings'

/**
 * One app's notifications: its general switches, and unfolded its kinds'. Saved in Settings → Notifications, or
 * (`onSet`) elsewhere: an app being built keeps its own, always unfolded (`unfolded`).
 */
export function AppAlerts({
  app,
  icon,
  settings,
  onSet,
  unfolded = false
}: {
  app: NotificationApp
  icon?: string
  settings: NotificationSettings
  onSet?: (patch: Partial<NotificationAlerts>, kind?: string) => void
  unfolded?: boolean
}) {
  const { AppLogo } = notificationsApps()
  const general = appAlerts(settings, app.app)
  const set = (patch: Partial<NotificationAlerts>, kind?: string) =>
    onSet ? onSet(patch, kind) : saveSettings({ type: 'notification.alerts', app: app.app, kind, patch })
  return (
    <Collapsible className="border-t" {...(unfolded && { open: true })}>
      <div className="flex items-center px-3 py-2.5">
        <CollapsibleTrigger
          disabled={unfolded}
          className="group/app flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {!unfolded && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/app:rotate-90" />}
          <AppLogo icon={icon} name={app.name} size="md" />
          <span className="truncate">{app.name}</span>
        </CollapsibleTrigger>
        <AlertSwitch label={`${app.name}: in the list`} checked={general.list} onChange={(list) => set({ list })} />
        <AlertSwitch label={`${app.name}: banner`} checked={general.banner} disabled={!general.list} onChange={(banner) => set({ banner })} />
        <AlertSwitch label={`${app.name}: sound`} checked={general.sound} disabled={!general.list} onChange={(sound) => set({ sound })} />
      </div>
      <CollapsibleContent>
        {app.kinds.map((kind) => {
          const own = kindAlerts(settings, app.app, kind)
          const listed = general.list && own.list
          return (
            <div key={kind.id} className="flex items-center border-t bg-muted/30 px-3 py-2">
              <span className="flex min-w-0 flex-1 items-center gap-2 pl-8 text-sm text-muted-foreground">
                <NamedIcon name={kind.icon} className="size-4 shrink-0" />
                <span className="truncate">{kind.label}</span>
              </span>
              <AlertSwitch label={`${kind.label}: in the list`} checked={own.list} disabled={!general.list} onChange={(list) => set({ list }, kind.id)} />
              <AlertSwitch
                label={`${kind.label}: banner`}
                checked={own.banner}
                disabled={!listed || !general.banner}
                onChange={(banner) => set({ banner }, kind.id)}
              />
              <AlertSwitch
                label={`${kind.label}: sound`}
                checked={own.sound}
                disabled={!listed || !general.sound}
                onChange={(sound) => set({ sound }, kind.id)}
              />
            </div>
          )
        })}
      </CollapsibleContent>
    </Collapsible>
  )
}
