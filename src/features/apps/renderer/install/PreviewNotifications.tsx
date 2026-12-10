import { useState } from 'react'
import { BellIcon } from 'lucide-react'
import { appKey } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Spinner } from '@renshi/design/components/spinner'
import { AlertsCard, APP_ALERT_COLUMNS, AppAlerts, NotificationsPane, notificationsClient, usePreviewNotifications } from '../../../notifications/renderer'
import { AppHost } from '../host/AppHost'
import { StatusDot } from '@/components/StatusDot'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { report } from '@/lib/report'
import { appKeyState, keyRefusedLine, keyWithArticle } from '../apps'
import type { PreviewApp } from './use-preview-app'

/** Which notification is open in a preview's tab, or which are selected together (the Notifications screen's `Selection`). */
export interface PreviewNotificationsPlace {
  selected: string | null
  together: string[]
  lead: string | null
}

export const NO_PLACE: PreviewNotificationsPlace = { selected: null, together: [], lead: null }

/**
 * An app being built's Notifications tab: what its check brings from the service with the key entered while
 * building, as the Notifications screen shows it (`NotificationsPane`, no search, filters or tabs). Everything on it is
 * real, in the service; Show as banner is the one thing of its own.
 */
export function PreviewNotifications({
  preview,
  version,
  place,
  setPlace,
  onAddKey,
  onOpenInPreview
}: {
  preview: PreviewApp
  version: number | string
  place: PreviewNotificationsPlace
  setPlace: (patch: Partial<PreviewNotificationsPlace>) => void
  onAddKey: () => void
  /** Open in Preview: the Preview tab, on that page. */
  onOpenInPreview: (path: string) => void
}) {
  const { source, holder, manifest } = preview
  const id = appKey(source)
  const { items, app, trouble, checking } = usePreviewNotifications(id)
  const keys = manifest?.keys ?? []
  const { missing, refused } = appKeyState(keys, holder)

  if (missing) {
    return (
      <Empty className="border-none">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BellIcon />
          </EmptyMedia>
          <EmptyTitle>Add {keyWithArticle(missing)} to see notifications</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onAddKey}>
            Add key
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const line = refused ? (
    <TroubleLine status="warning" text={keyRefusedLine(refused, true, keys)} action="Change key" onAction={onAddKey} />
  ) : (
    trouble?.kind === 'unreachable' && <TroubleLine status="off" text={`The check fails: ${trouble.error ?? 'no answer'}`} />
  )
  return (
    <NotificationsPane
      embedded
      items={items}
      shown={items}
      apps={app ? [app] : []}
      icons={{}}
      place={place}
      setPlace={setPlace}
      head={() => line}
      empty={
        checking && !items.length ? (
          <div className="flex justify-center pt-12">
            <Spinner />
          </div>
        ) : (
          <Empty className="border-none pt-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BellIcon />
              </EmptyMedia>
              <EmptyTitle>No notifications</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )
      }
      renderPage={(_, path) => <AppHost source={source} version={version} path={path} onLeave={onOpenInPreview} />}
      onOpen={(n) => n.page && onOpenInPreview(n.page)}
      openLabel="Open in Preview"
      showBanner={(n) => report(notificationsClient.showBanner(n.id).then((shown) => shown || Promise.reject(new Error('no banner'))), 'Could not show the banner')}
    />
  )
}

/** A line above the list: a refused key (with Change key), or a check that fails. */
function TroubleLine({ status, text, action, onAction }: { status: 'warning' | 'off'; text: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4 text-xs">
      <StatusDot status={status} />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {action && (
        <Button variant="outline" size="xs" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  )
}

/**
 * An app being built's Alerts tab: Settings → Notifications' block for this one app (its general row, then each kind,
 * unfolded), on the preview's own switches. They never reach an installation: Install starts from the kinds' defaults.
 */
export function PreviewAlerts({ preview }: { preview: PreviewApp }) {
  const settings = useSettings()
  const id = appKey(preview.source)
  const { app } = usePreviewNotifications(id)
  if (!app) return null
  const own = settings.appPreviews?.[id]?.alerts
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col p-4">
      <AlertsCard title="Notifications" columns={APP_ALERT_COLUMNS}>
        <AppAlerts
          unfolded
          app={app}
          settings={{ apps: own ? { [id]: own } : {}, views: [] }}
          onSet={(patch, kind) => saveSettings({ type: 'app.preview.alerts', id, kind, patch })}
        />
      </AlertsCard>
    </div>
  )
}

/** The Refresh at the right of the tab row while Notifications shows: a check now, a spinner while one runs. */
export function PreviewRefresh({ holderId }: { holderId: string }) {
  const { checking } = usePreviewNotifications(holderId)
  const [asked, setAsked] = useState(false)
  const busy = checking || asked
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={busy}
      onClick={() => {
        setAsked(true)
        report(notificationsClient.check(holderId).finally(() => setAsked(false)), 'Could not check the app')
      }}
    >
      {busy && <Spinner data-icon="inline-start" />}
      Refresh
    </Button>
  )
}
