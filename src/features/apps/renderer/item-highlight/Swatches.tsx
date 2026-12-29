import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode, Ref } from 'react'
import { PipetteIcon } from 'lucide-react'
import { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
import type { ItemHighlightColor } from '../../shared'
import { HIGHLIGHT_PRESETS } from './look'

/**
 * The highlight's colour: the five presets (their tokens) and Custom, as one radio group (one tab stop, arrow keys).
 * Custom shows the colour as picked, or a pipette until there is one; `custom` wraps its item (the picker's anchor).
 * `onCustomPress` is a press of Custom (a click, Space or Enter), never the arrow keys moving onto it: they only choose.
 */
export function Swatches({
  value,
  customHex,
  onChange,
  onCustomPress,
  customRef,
  custom = (item) => item
}: {
  value: ItemHighlightColor
  customHex: string | null
  onChange: (color: ItemHighlightColor) => void
  onCustomPress?: () => void
  customRef?: Ref<HTMLButtonElement>
  custom?: (item: ReactNode) => ReactNode
}) {
  // Radix clicks the radio an arrow key moves onto: such a click has no pointer (`detail` 0), as Space's has none either,
  // so Space and Enter are taken here (Space's own click prevented) and only a pointer's click counts.
  const click = (e: MouseEvent) => e.detail > 0 && onCustomPress?.()
  const key = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    onChange('custom')
    onCustomPress?.()
  }
  return (
    <RadioGroup aria-label="Color" value={value} onValueChange={(v) => onChange(v as ItemHighlightColor)} className="flex w-auto items-center gap-2">
      {Object.entries(HIGHLIGHT_PRESETS).map(([id, preset]) => (
        <RadioGroupItem key={id} value={id} variant="swatch" aria-label={preset.name} title={preset.name} style={{ '--swatch': preset.fill } as CSSProperties} />
      ))}
      {custom(
        <RadioGroupItem value="custom" variant="swatch" aria-label="Custom" title="Custom" style={customHex ? ({ '--swatch': customHex } as CSSProperties) : undefined}
          ref={customRef}
          onClick={click}
          onKeyDown={key}
        >
          {!customHex && (
            <span className="flex size-full items-center justify-center rounded-full border border-dashed border-muted-foreground">
              <PipetteIcon className="size-3" />
            </span>
          )}
        </RadioGroupItem>
      )}
    </RadioGroup>
  )
}
