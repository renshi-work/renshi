import { Field, FieldLabel } from '@renshi/design/components/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { SettingRow } from '@/settings/SettingRow'
import type { ItemHighlightColor, ItemHighlightMode, ItemHighlightStyle } from '../../shared'
import { useRenshiTheme } from '../host/renshi-theme'
import { ItemHighlightMiniature } from './ItemHighlightMiniature'
import { customHex, highlightColor, itemHighlightLook, type ItemHighlightSettings } from './look'
import { Swatches } from './Swatches'

const MODES: Array<{ id: ItemHighlightMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'hover', label: 'On hover' },
  { id: 'always', label: 'Always' }
]
const STYLES: Array<{ id: ItemHighlightStyle; label: string }> = [
  { id: 'fill-outline', label: 'Fill and outline' },
  { id: 'fill', label: 'Fill' },
  { id: 'outline', label: 'Outline' }
]

export type ItemHighlightChange =
  | { key: 'itemHighlight'; value: ItemHighlightMode }
  | { key: 'itemHighlightColor'; value: ItemHighlightColor }
  | { key: 'itemHighlightStyle'; value: ItemHighlightStyle }

/** Settings → Appearance: when app items are highlighted, then (not Off) their colour, style and a miniature, as one block. */
export function ItemHighlightSetting() {
  const settings = useSettings()
  const dark = useRenshiTheme() === 'dark'
  return <ItemHighlightBlock settings={settings} dark={dark} onChange={({ key, value }) => saveSettings({ type: 'preference', key, value })} />
}

export function ItemHighlightBlock({ settings, dark, onChange }: { settings: ItemHighlightSettings; dark: boolean; onChange: (change: ItemHighlightChange) => void }) {
  const look = itemHighlightLook(settings, dark)
  const mode = look?.mode ?? 'off'
  return (
    <div className="flex flex-col">
      <SettingRow
        id="item-highlight"
        label="Highlight interactive items"
        description="In apps, what you can hand to the agent: drag it into a chat, start a session with it or attach it."
      >
        <Select value={mode} onValueChange={(v) => onChange({ key: 'itemHighlight', value: v as ItemHighlightMode })}>
          <SelectTrigger className="w-40" aria-label="Highlight interactive items">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {MODES.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingRow>
      {look && (
        <div className="flex flex-col gap-4 pb-5">
          <Field orientation="horizontal">
            <FieldLabel>Color</FieldLabel>
            <Swatches
              value={highlightColor(settings)}
              customHex={customHex(settings)}
              onChange={(value) => onChange({ key: 'itemHighlightColor', value })}
            />
          </Field>
          <Field orientation="horizontal">
            <FieldLabel>Style</FieldLabel>
            <Select value={look.style} onValueChange={(v) => onChange({ key: 'itemHighlightStyle', value: v as ItemHighlightStyle })}>
              <SelectTrigger className="w-40" aria-label="Style">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {STYLES.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <ItemHighlightMiniature look={look} />
        </div>
      )}
    </div>
  )
}
