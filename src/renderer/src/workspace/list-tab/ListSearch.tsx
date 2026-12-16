import { useRef } from 'react'
import { SearchIcon, XIcon } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'

/**
 * The search field at the top of a list (Artifacts, Uploads; Files has its own, the same): Esc clears it, ↓ goes to the
 * first hit (`onDown`), ↵ opens it (`onEnter`).
 */
export function ListSearch({
  value,
  onChange,
  placeholder,
  onDown,
  onEnter
}: {
  value: string
  onChange: (value: string) => void
  /** Also its accessible name. */
  placeholder: string
  onDown: () => void
  onEnter: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const clear = () => {
    onChange('')
    field.current?.focus()
  }
  return (
    <InputGroup className="mr-0.5 h-7 min-w-0 flex-1">
      <InputGroupAddon>
        <SearchIcon className="size-3.5" />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        aria-label={placeholder}
        placeholder={placeholder}
        spellCheck={false}
        className="text-2sm md:text-2sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') onDown()
          else if (e.key === 'Enter' && value.trim()) onEnter()
          else if (e.key === 'Escape' && value) clear()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="Clear the search" onClick={clear}>
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}
