import { NOTIFICATION_SOUNDS } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { AlertSwitch } from './AlertSwitch'
import { AlertsCard, APP_ALERT_COLUMNS } from './AlertsCard'
import { AppAlerts } from './AppAlerts'
import { notificationsApps } from './apps'
import { useNotifications } from './use-notifications'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { settingsClient } from '@/lib/clients'
import { report } from '@/lib/report'

type PreferenceKey = Extract<Parameters<typeof saveSettings>[0], { type: 'preference' }>['key']

const save = (key: PreferenceKey) => (value: unknown) => saveSettings({ type: 'preference', key, value })

/** Settings → Notifications: what raises a banner, plays a sound or enters the list, for sessions and for each app. */
export function NotificationsSettings() {
  const settings = useSettings()
  const { apps } = useNotifications()
  const icons = notificationsApps().useAppIcons()
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-8 pt-8 pb-16">
      <h1 className="pb-2 text-2xl font-semibold tracking-tight">Notifications</h1>
      <AlertsCard id="notify-sessions" title="Sessions" columns={['Banner', 'Sound']}>
        <SessionRow
          id="notify-finish"
          label="A session finishes"
          banner={settings.notifyOnFinish}
          sound={settings.soundOnFinish}
          onBanner={save('notifyOnFinish')}
          onSound={save('soundOnFinish')}
        />
        <SessionRow
          id="notify-approval"
          label="A session needs you"
          banner={settings.notifyOnApproval}
          sound={settings.soundOnApproval}
          onBanner={save('notifyOnApproval')}
          onSound={save('soundOnApproval')}
        />
      </AlertsCard>
      {apps.length > 0 && (
        <AlertsCard id="notify-apps" title="Apps" columns={APP_ALERT_COLUMNS}>
          {apps.map((app) => (
            <AppAlerts key={app.app} app={app} icon={icons[app.app]} settings={settings.notifications} />
          ))}
        </AlertsCard>
      )}
      <div id="setting-notification-sound" className="flex scroll-mt-6 items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
        <span className="flex-1">Sound</span>
        <Select value={settings.notificationSound} onValueChange={save('notificationSound')}>
          <SelectTrigger className="w-40" aria-label="Sound">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {NOTIFICATION_SOUNDS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={() => report(settingsClient.playSound(settings.notificationSound), 'Could not play the sound')}>
          Test
        </Button>
      </div>
    </div>
  )
}

function SessionRow({
  id,
  label,
  banner,
  sound,
  onBanner,
  onSound
}: {
  id: string
  label: string
  banner: boolean
  sound: boolean
  onBanner: (on: boolean) => void
  onSound: (on: boolean) => void
}) {
  return (
    <div id={`setting-${id}`} className="flex items-center border-t px-3 py-2.5 text-sm">
      <span className="flex-1">{label}</span>
      <AlertSwitch label={`${label}: banner`} checked={banner} onChange={onBanner} />
      <AlertSwitch label={`${label}: sound`} checked={sound} onChange={onSound} />
    </div>
  )
}
