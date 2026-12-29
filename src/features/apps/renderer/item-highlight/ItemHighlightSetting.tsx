import { useEffect, useRef, useState } from 'react'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { ColorPicker } from '@/components/ColorPicker'
import { hsvToHex, oklchToHex, parseOklch } from '@/lib/color'
import { SettingRow } from '@/settings/SettingRow'
import type { ItemHighlightColor, ItemHighlightMode, ItemHighlightStyle } from '../../shared'
import { useRenshiTheme } from '../host/renshi-theme'
import { ItemHighlightMiniature } from './ItemHighlightMiniature'
import { customHex, highlightColor, HIGHLIGHT_PRESETS, itemHighlightLook, type ItemHighlightSettings } from './look'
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
  | { key: 'itemHighlightCustomColor'; value: string }

/** A preset's colour as the window draws it now (its token, read from the theme), for the picker to start on. */
function presetHex(color: ItemHighlightColor): string {
  const token = HIGHLIGHT_PRESETS[color === 'custom' ? 'orange' : color].fill.slice('var('.length, -1)
  const value = parseOklch(getComputedStyle(document.documentElement).getPropertyValue(token))
  return value ? oklchToHex(value) : hsvToHex({ h: 0, s: 0, v: 0.5 })
}

/** A colour being picked: shown at once, saved at most every 100 ms and at each end of a move, until the picker closes. */
function useCustomDraft(save: (hex: string) => void) {
  const [draft, setDraft] = useState<string | null>(null)
  const saving = useRef({ save, pending: null as string | null, timer: null as ReturnType<typeof setTimeout> | null })
  useEffect(() => {
    saving.current.save = save
  })
  const flush = () => {
    const s = saving.current
    if (s.timer) clearTimeout(s.timer)
    s.timer = null
    if (s.pending) s.save(s.pending)
    s.pending = null
  }
  useEffect(() => () => flush(), [])
  return {
    draft,
    change(hex: string) {
      setDraft(hex)
      saving.current.pending = hex
      saving.current.timer ??= setTimeout(flush, 100)
    },
    commit(hex: string) {
      setDraft(hex)
      saving.current.pending = hex
      flush()
    },
    done() {
      flush()
      setDraft(null)
    }
  }
}

export function ItemHighlightSetting() {
  const settings = useSettings()
  const dark = useRenshiTheme() === 'dark'
  return <ItemHighlightBlock settings={settings} dark={dark} onChange={({ key, value }) => saveSettings({ type: 'preference', key, value })} />
}

export function ItemHighlightBlock({ settings: saved, dark, onChange }: { settings: ItemHighlightSettings; dark: boolean; onChange: (change: ItemHighlightChange) => void }) {
  const { draft, change, commit, done } = useCustomDraft((value) => onChange({ key: 'itemHighlightCustomColor', value }))
  const [picking, setPicking] = useState(false)
  const customSwatch = useRef<HTMLButtonElement>(null)
  const closedOutside = useRef(false)
  const settings = draft ? { ...saved, itemHighlightCustomColor: draft } : saved
  const look = itemHighlightLook(settings, dark)
  const hex = customHex(settings)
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
          <Field orientation="horizontal" className="justify-between">
            <FieldLabel>Color</FieldLabel>
            <Swatches
              value={highlightColor(settings)}
              customHex={hex}
              onChange={(value) => onChange({ key: 'itemHighlightColor', value })}
              customRef={customSwatch}
              onCustomPress={() => {
                // The first time, the picker starts on the colour chosen until now.
                if (!hex) commit(presetHex(highlightColor(settings)))
                setPicking(true)
              }}
              custom={(item) => (
                <Popover
                  open={picking}
                  onOpenChange={(open) => {
                    setPicking(open)
                    if (!open) done()
                  }}
                >
                  <PopoverAnchor asChild>{item}</PopoverAnchor>
                  <PopoverContent
                    align="end"
                    className="w-auto"
                    onInteractOutside={() => (closedOutside.current = true)}
                    onCloseAutoFocus={(e) => {
                      // No trigger to go back to (the swatch is an anchor): back to Custom, unless the user pressed elsewhere.
                      e.preventDefault()
                      if (!closedOutside.current) customSwatch.current?.focus()
                      closedOutside.current = false
                    }}
                  >
                    {hex && <ColorPicker value={hex} onChange={change} onCommit={commit} />}
                  </PopoverContent>
                </Popover>
              )}
            />
          </Field>
          <Field orientation="horizontal" className="justify-between">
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
