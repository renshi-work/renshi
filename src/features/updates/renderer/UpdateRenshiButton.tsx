import { useState } from 'react'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { updatesClient } from './client'
import { useUpdateState } from './use-update-state'
import { report } from '@/lib/report'

/** Looks for a new Renshi, then (once downloaded) quits, installs it and relaunches. */
export function UpdateRenshiButton() {
  const update = useUpdateState()
  const [installing, setInstalling] = useState(false)
  const busy = update?.status === 'checking' || update?.status === 'downloading'
  return update?.status === 'ready' ? (
    <Button
      size="sm"
      disabled={installing}
      onClick={() => {
        setInstalling(true)
        void updatesClient.install().then(setInstalling, () => setInstalling(false))
      }}
    >
      {installing && <Spinner data-icon="inline-start" />}
      Update and restart
    </Button>
  ) : (
    <Button
      variant="outline"
      size="sm"
      disabled={!update || update.status === 'unavailable' || busy}
      onClick={() => report(updatesClient.check(), 'Could not look for updates')}
    >
      {busy ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
      Check for updates
    </Button>
  )
}
