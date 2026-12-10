import { useState } from 'react'
import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { SettingRow } from '@/settings/SettingRow'
import type { UpdateState } from '../shared'
import { updatesClient } from './client'
import { useUpdateState } from './use-update-state'
import { report } from '@/lib/report'

function statusLine(update: UpdateState): string | undefined {
  switch (update.status) {
    case 'unavailable':
      return update.unavailable === 'package' ? 'Install new versions with the latest .deb.' : 'Updates only run in the installed app.'
    case 'checking':
      return 'Checking for updates…'
    case 'downloading':
      return `Downloading ${update.version}…`
    case 'ready':
      return `${update.version} is ready to install.`
    case 'latest':
      return 'Up to date.'
    case 'error':
      return update.error
  }
}

/** The running version, the update state, and a manual check (features/updates/main/updater.ts). */
export function UpdatesSetting() {
  const update = useUpdateState()
  const [installing, setInstalling] = useState(false)
  const busy = update?.status === 'checking' || update?.status === 'downloading'
  return (
    <SettingRow id="updates" label={update ? `Renshi ${update.current}` : 'Renshi'} description={update && statusLine(update)}>
      {update?.status === 'ready' ? (
        <Button
          size="sm"
          disabled={installing}
          onClick={() => {
            setInstalling(true)
            void updatesClient.install().catch(() => setInstalling(false))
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
      )}
    </SettingRow>
  )
}
