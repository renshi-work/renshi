import { SettingRow } from '@/settings/SettingRow'
import { statusLine } from './status-line'
import { UpdateRenshiButton } from './UpdateRenshiButton'
import { useUpdateState } from './use-update-state'

/** The running version, the update state, and a manual check (features/updates/main/updater.ts). */
export function UpdatesSetting() {
  const update = useUpdateState()
  return (
    <SettingRow id="updates" label={update ? `Renshi ${update.current}` : 'Renshi'} description={update && statusLine(update)}>
      <UpdateRenshiButton />
    </SettingRow>
  )
}
