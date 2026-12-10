import { useEffect, useState } from 'react'
import type { NotificationTrouble } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { notificationsApps, type AppKeyDef } from './apps'
import { StatusDot } from '@/components/StatusDot'
import { relativeTime } from '@/lib/time'
import { notificationsClient, appsClient } from './client'
import { ignore } from '@/lib/report'

/** Why an app's list may be out of date: its key is refused (on top of the list, with Change key), or its service does not answer (at its foot, quiet, with Try again). */
export function NotificationTroubleLine({ trouble: t, appName }: { trouble: NotificationTrouble; appName: string }) {
  const appParts = notificationsApps()
  const [keys, setKeys] = useState<AppKeyDef[]>([])
  const [changing, setChanging] = useState(0)
  const [open, setOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    if (t.kind !== 'refused') return
    let live = true
    void appsClient.list().then((apps) => live && setKeys(apps.find((a) => a.id === t.app)?.manifest.keys ?? [])).catch(ignore)
    return () => {
      live = false
    }
  }, [t.app, t.kind])

  if (t.kind === 'refused') {
    const def = keys.find((k) => k.name === t.key)
    return (
      <div className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4 text-xs">
        <StatusDot status="warning" />
        <span className="min-w-0 flex-1 truncate">{appParts.refusedKeyLine(def ?? { name: t.key ?? '', service: appName }, keys)}</span>
        <Button
          variant="outline"
          size="xs"
          disabled={!def}
          onClick={() => {
            setChanging((n) => n + 1)
            setOpen(true)
          }}
        >
          Change key
        </Button>
        {def && <appParts.ChangeKeyDialog key={changing} app={t.app} installation={t.installation} defs={keys} open={open} onOpenChange={setOpen} />}
      </div>
    )
  }
  const tryAgain = async () => {
    setChecking(true)
    await notificationsClient.check(t.installation).catch(() => {})
    setChecking(false)
  }
  return (
    <div className="flex shrink-0 items-center gap-2 border-t py-1.5 pr-2 pl-4 text-xs text-muted-foreground">
      <StatusDot status="off" />
      <span className="min-w-0 flex-1 truncate">{t.checkedAt ? `${appName} last checked ${relativeTime(t.checkedAt)}` : `${appName} could not be checked`}</span>
      <Button variant="ghost" size="xs" disabled={checking} onClick={() => void tryAgain()}>
        {checking && <Spinner data-icon="inline-start" />}
        Try again
      </Button>
    </div>
  )
}
