import { useState } from 'react'
import { XIcon } from 'lucide-react'
import { AppMark } from '@/components/AppMark'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { updatesClient } from './client'
import { useUpdateState } from './use-update-state'

/**
 * Bottom-left, once a new version has downloaded: Update quits, installs it and relaunches.
 * Dismissed, it stays away until the next launch (the update still installs on quit).
 */
export function UpdateToast() {
  const update = useUpdateState()
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  if (update?.status !== 'ready' || dismissed === update.version) return null

  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-50 flex w-60 animate-in items-center gap-3 rounded-xl border bg-popover py-2.5 pr-2 pl-3 text-popover-foreground shadow-lg duration-300 fade-in slide-in-from-bottom-2"
    >
      <AppMark className="size-5" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium">Update available</div>
        <div className="truncate text-xs text-muted-foreground">Renshi {update.version}</div>
      </div>
      <Button
        size="sm"
        disabled={installing}
        onClick={() => {
          setInstalling(true)
          void updatesClient.install().then(setInstalling, () => setInstalling(false))
        }}
      >
        {installing && <Spinner data-icon="inline-start" />}
        Update
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => setDismissed(update.version ?? '')}>
        <XIcon />
      </Button>
    </div>
  )
}
