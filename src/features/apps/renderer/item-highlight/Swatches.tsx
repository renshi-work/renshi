import type { CSSProperties, ReactNode } from 'react'
import { PipetteIcon } from 'lucide-react'
import { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
import type { ItemHighlightColor } from '../../shared'
import { HIGHLIGHT_PRESETS } from './look'

/**
 * The highlight's colour: the five presets (their tokens) and Custom, as one radio group (one tab stop, arrow keys).
 * Custom shows the colour as picked, or a pipette until there is one; `custom` wraps its item (the picker's anchor).
 */
export function Swatches({
  value,
  customHex,
  onChange,
  onCustomClick,
  custom = (item) => item
}: {
  value: ItemHighlightColor
  customHex: string | null
  onChange: (color: ItemHighlightColor) => void
  onCustomClick?: () => void
  custom?: (item: ReactNode) => ReactNode
}) {
  return (
    <RadioGroup aria-label="Color" value={value} onValueChange={(v) => onChange(v as ItemHighlightColor)} className="flex w-auto items-center gap-2">
      {Object.entries(HIGHLIGHT_PRESETS).map(([id, preset]) => (
        <RadioGroupItem key={id} value={id} variant="swatch" aria-label={preset.name} title={preset.name} style={{ '--swatch': preset.fill } as CSSProperties} />
      ))}
      {custom(
        <RadioGroupItem value="custom" variant="swatch" aria-label="Custom" title="Custom" style={customHex ? ({ '--swatch': customHex } as CSSProperties) : undefined} onClick={onCustomClick}>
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
