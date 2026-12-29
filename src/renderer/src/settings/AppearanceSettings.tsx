import type { Theme } from '../../../shared/app-settings'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import type { SettingsPageProps } from '@/settings/page-entry'
import { saveSettings, useSettings } from '@/hooks/use-settings'

const THEMES: Array<{ id: Theme; label: string }> = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' }
]

/** Settings → Appearance: Theme, then the rows features add to it (the apps' item highlight). */
export function AppearanceSettings({ rows }: SettingsPageProps) {
  const settings = useSettings()
  return (
    <SettingsPage title="Appearance">
      <SettingRow
        id="theme"
        label="Theme"
        description="System follows your OS setting. Pages in the test browser keep their own color scheme."
      >
        <Select value={settings.theme} onValueChange={(v) => saveSettings({ type: 'preference', key: 'theme', value: v as Theme })}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {THEMES.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingRow>
      {rows}
    </SettingsPage>
  )
}
