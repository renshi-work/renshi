import type { AppNotification } from '../shared'
import { Button } from '@renshi/design/components/button'
import { notificationAge } from './list'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/** What an open notification shows when its app names no page: what it carries, and a link to the service. */
export function NotificationPlainPage({ notification: n, appName, now }: { notification: AppNotification; appName: string; now: number }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-start gap-3 overflow-y-auto px-6 py-5 text-sm/relaxed">
      <span className="text-xs text-muted-foreground">
        {appName} · {notificationAge(n.at, now)}
      </span>
      <p className="whitespace-pre-wrap">{n.text}</p>
      {n.url && (
        <Button variant="link" size="inline" onClick={() => report(systemClient.openExternal(n.url!), 'Could not open the link')}>
          <span className="text-info">Open in {appName}</span>
        </Button>
      )}
    </div>
  )
}
