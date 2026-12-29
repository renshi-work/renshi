import type { SettingRowEntry } from '@/settings/page-entry'
import { ItemHighlightSetting } from './ItemHighlightSetting'

/** Settings → Appearance, after Theme: the item highlight in app pages. */
export const itemHighlightSettingRow: SettingRowEntry = {
  id: 'item-highlight',
  page: 'appearance',
  label: 'Highlight interactive items',
  keywords: 'highlight interactive drag apps items color colour custom picker style hover always',
  Row: ItemHighlightSetting
}
