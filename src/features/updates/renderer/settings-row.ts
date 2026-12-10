import type { SettingRowEntry } from '@/settings/page-entry'
import { UpdatesSetting } from './UpdatesSetting'

/** Settings → General's last row: the running version, the update state, Check for updates / Update and restart. */
export const updatesSettingRow: SettingRowEntry = {
  id: 'updates',
  page: 'general',
  label: 'Check for updates',
  keywords: 'version update upgrade release about',
  Row: UpdatesSetting
}
