import { useState } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { cn } from '@/lib/utils'

/**
 * A setting picked from a long list with a search field (a language, a time zone): "This computer's (…)" first, which
 * clears the value, then the options.
 */
export function SearchSelect({
  label,
  value,
  options,
  computer,
  placeholder,
  onChange
}: {
  /** What it sets, for screen readers ("Language"). */
  label: string
  /** The value set; '' : the computer's. */
  value: string
  options: { value: string; label: string }[]
  /** The computer's own value, as a label ("English (United States)"). */
  computer: string
  placeholder: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const pick = (next: string) => {
    setOpen(false)
    if (next !== value) onChange(next)
  }
  const current = options.find((o) => o.value === value)?.label ?? value
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label={label} className="w-64 justify-between">
          <span className={cn('truncate font-normal', !value && 'text-muted-foreground')}>{value ? current : `This computer's (${computer})`}</span>
          <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" padding="none" className="w-64">
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>Nothing found.</CommandEmpty>
            <CommandGroup>
              <CommandItem value={`this computer ${computer}`} onSelect={() => pick('')}>
                <span className="truncate">This computer's ({computer})</span>
                {!value && <CheckIcon className="ml-auto" />}
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              {options.map((option) => (
                <CommandItem key={option.value} value={`${option.label} ${option.value}`} onSelect={() => pick(option.value)}>
                  <span className="truncate">{option.label}</span>
                  {option.value === value && <CheckIcon className="ml-auto" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
