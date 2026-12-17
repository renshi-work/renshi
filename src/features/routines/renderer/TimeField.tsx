import { useId, useRef, useState } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { cn } from '@/lib/utils'
import type { ClockTime } from '../shared'
import { HALF_HOURS, nearHalfHour, parseClock } from './schedule-form'

/**
 * A time of day: typed ("9", "14:35"), or picked from a list of half hours that opens under it. Enter and leaving the
 * field save what is there; Esc, or words that are no time, bring the saved one back.
 */
export function TimeField({ value, onChange }: { value: ClockTime; onChange: (time: ClockTime) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  /** The half hour the arrows are on; null until they are used, so Enter saves the words. */
  const [active, setActive] = useState<number | null>(null)
  const group = useRef<HTMLDivElement>(null)
  const list = useId()

  const close = () => {
    setOpen(false)
    setActive(null)
  }
  const commit = (text: string | null) => {
    const time = text === null ? undefined : parseClock(text)
    setTyped(null)
    close()
    if (time && time !== value) onChange(time)
  }
  const show = () => {
    setOpen(true)
    setActive(null)
  }
  // Where the list is: on the arrows' half hour, else near the time typed so far.
  const at = active ?? nearHalfHour(parseClock(typed ?? '') ?? value)

  return (
    <Popover open={open} onOpenChange={(next) => !next && close()}>
      <PopoverAnchor asChild>
        <InputGroup ref={group} className="h-7 w-22">
          <InputGroupInput
            role="combobox"
            aria-label="Time"
            aria-expanded={open}
            aria-controls={open ? list : undefined}
            aria-activedescendant={open && active !== null ? `${list}-${active}` : undefined}
            aria-autocomplete="none"
            autoComplete="off"
            spellCheck={false}
            textSize="sm"
            className="tabular-nums"
            value={typed ?? value}
            onFocus={(e) => e.currentTarget.select()}
            onClick={show}
            onChange={(e) => {
              setTyped(e.target.value)
              show()
            }}
            onBlur={() => commit(typed)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                if (!open) return show()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setActive((at + step + HALF_HOURS.length) % HALF_HOURS.length)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                commit(active === null ? typed : HALF_HOURS[active])
              } else if (e.key === 'Escape' && (open || typed !== null)) {
                e.preventDefault()
                e.stopPropagation()
                setTyped(null)
                close()
              }
            }}
          />
          <InputGroupAddon
            align="inline-end"
            className="pr-2"
            // A press on the chevron leaves the keyboard in the field.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (open) return close()
              group.current?.querySelector('input')?.focus()
              show()
            }}
          >
            <ChevronDownIcon className="size-4" />
          </InputGroupAddon>
        </InputGroup>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        padding="sm"
        className="max-h-60 w-(--radix-popover-trigger-width) overflow-y-auto"
        // The keyboard stays in the field, which a press on it must not close.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => group.current?.contains(e.target as Node) && e.preventDefault()}
      >
        <div role="listbox" id={list} aria-label="Time">
          {HALF_HOURS.map((time, i) => (
            <div
              key={time}
              ref={i === at ? showRow : undefined}
              role="option"
              id={`${list}-${i}`}
              aria-selected={time === value}
              className={cn('flex cursor-default items-center justify-between rounded-md px-1.5 py-1 text-2sm tabular-nums hover:bg-accent', i === active && 'bg-accent')}
              // Before the field's blur, which would save what is typed.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(time)}
            >
              {time}
              {time === value && <CheckIcon aria-hidden className="size-4" />}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const showRow = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })
