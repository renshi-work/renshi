import { useId, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Input } from '@renshi/design/components/input'
import { Label } from '@renshi/design/components/label'
import { Slider } from '@renshi/design/components/slider'
import { hexToHsv, hsvToHex, normalizeHex, type Hsv } from '@/lib/color'

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/**
 * Any colour, no opacity: a saturation / value area (pointer, arrow keys), a hue strip and its hex. `onChange` follows
 * each move, `onCommit` the end of one (a release, a key, a valid hex typed). Six hex digits, with or without `#`;
 * anything else keeps the last good colour, which the field shows again when it loses focus.
 */
export function ColorPicker({ value, onChange, onCommit }: { value: string; onChange: (hex: string) => void; onCommit: (hex: string) => void }) {
  // The HSV kept here: a hex loses the hue of a grey and the saturation of black.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value) ?? { h: 0, s: 0, v: 0 })
  const [text, setText] = useState(value)
  const [typing, setTyping] = useState(false)
  const hexId = useId()
  // A value from outside (another hex than the thumbs make) moves them; the field too unless it is being typed in.
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    if (hsvToHex(hsv) !== value) {
      const next = hexToHsv(value)
      if (next) setHsv(next)
      if (!typing) setText(value)
    }
  }

  const move = (next: Hsv, commit = false) => {
    setHsv(next)
    const hex = hsvToHex(next)
    setText(hex)
    onChange(hex)
    if (commit) onCommit(hex)
  }

  const at = (e: PointerEvent<HTMLDivElement>): Hsv => {
    const box = e.currentTarget.getBoundingClientRect()
    return { h: hsv.h, s: clamp01((e.clientX - box.left) / box.width), v: clamp01(1 - (e.clientY - box.top) / box.height) }
  }
  const areaKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.01
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const d = by[e.key]
    if (!d) return
    e.preventDefault()
    move({ h: hsv.h, s: clamp01(hsv.s + d[0]), v: clamp01(hsv.v + d[1]) }, true)
  }

  const hex = hsvToHex(hsv)
  const hue = hsvToHex({ h: hsv.h, s: 1, v: 1 })
  return (
    <div className="flex w-58 flex-col gap-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        aria-valuenow={Math.round(hsv.s * 100)}
        className="relative h-32 w-full touch-none rounded-md color-picker-area outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        style={{ '--picker-hue': hue, '--picker-x': `${hsv.s * 100}%`, '--picker-y': `${(1 - hsv.v) * 100}%`, '--picker-color': hex } as CSSProperties}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          move(at(e))
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(at(e))}
        onPointerUp={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          e.currentTarget.releasePointerCapture(e.pointerId)
          move(at(e), true)
        }}
        onKeyDown={areaKey}
      >
        {/* eslint-disable-next-line better-tailwindcss/no-restricted-classes -- a picker's thumb is white on any colour, in both themes */}
        <span className="pointer-events-none absolute top-(--picker-y) left-(--picker-x) size-3.5 -translate-1/2 rounded-full border-2 border-white bg-(--picker-color) shadow-sm" />
      </div>
      <div className="rounded-full color-picker-hue">
        <Slider
          variant="hue"
          aria-label="Hue"
          min={0}
          max={360}
          step={1}
          value={[hsv.h]}
          style={{ '--slider-thumb': hue } as CSSProperties}
          onValueChange={([h]) => move({ ...hsv, h })}
          onValueCommit={([h]) => move({ ...hsv, h }, true)}
        />
      </div>
      <div className="flex items-center gap-3">
        <Label htmlFor={hexId}>
          Hex
        </Label>
        <Input
          id={hexId}
          variant="mono"
          value={text}
          spellCheck={false}
          maxLength={7}
          onFocus={() => setTyping(true)}
          onChange={(e) => {
            setText(e.target.value)
            const typed = normalizeHex(e.target.value)
            if (!typed) return
            setHsv(hexToHsv(typed)!)
            onChange(typed)
            onCommit(typed)
          }}
          onBlur={() => {
            setTyping(false)
            setText(hex)
          }}
        />
      </div>
    </div>
  )
}
