import { useEffect, useRef, useState, type ReactNode } from 'react'
import { XIcon } from 'lucide-react'
import { useQuery } from '@renshi/app'
import {
  Button,
  cn,
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useComboboxAnchor
} from '@renshi/ui'
import { mail } from '../calls'
import { personLine, personName, type Person } from '../types'
import { isAddress, parsePeople, samePerson, withPeople } from './people'

/**
 * A row of recipients (To, Cc, Bcc): chips, and a field whose words become chips on Enter, a comma, Tab or leaving it.
 * People are suggested from those written to most (`mail.contacts`); a paste of several addresses makes several chips.
 * A chip that is no address is red, and Send says so under the row (`error`).
 */
export function RecipientRow({
  name,
  label,
  people,
  onChange,
  error,
  focus,
  right
}: {
  /** The field's name for screen readers: "To". */
  name: string
  label: ReactNode
  people: Person[]
  onChange: (people: Person[]) => void
  error?: string
  /** Bumped to put the caret in the field. */
  focus?: number
  right?: ReactNode
}) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const anchor = useComboboxAnchor()
  const highlighted = useRef<Person | undefined>(undefined)

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 150)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    if (focus) input.current?.focus()
  }, [focus])

  const found = useQuery(() => (q ? mail.contacts(q) : Promise.resolve([] as Person[])), [q])
  const suggestions = text.trim() ? (found.data ?? []).filter((p) => !people.some((x) => samePerson(p, x))) : []

  /** The words typed, as chips. */
  const commit = (words = text) => {
    const more = parsePeople(words)
    setText('')
    if (more.length) onChange(withPeople(people, more))
  }
  /** Inside quotes ("Doe, Jo" <jo@…>) a comma is the name's. */
  const quoting = (text.match(/"/g) ?? []).length % 2 === 1

  return (
    <>
      <div className="flex min-h-9 items-start gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="flex h-5.5 w-7 flex-none items-center text-xs text-muted-foreground">{label}</span>
        <Combobox
          multiple
          items={suggestions}
          value={people}
          onValueChange={(value: Person[]) => {
            onChange(value)
            setText('')
          }}
          inputValue={text}
          onInputValueChange={(value: string) => setText(value)}
          open={open && suggestions.length > 0}
          onOpenChange={(next: boolean) => setOpen(next)}
          onItemHighlighted={(value: Person | undefined) => {
            highlighted.current = value
          }}
          itemToStringLabel={(p: Person) => personName(p)}
          isItemEqualToValue={(a: Person, b: Person) => samePerson(a, b)}
          filter={null}
          autoHighlight
        >
          <ComboboxChips
            ref={anchor}
            className="min-h-5.5 flex-1 gap-1 border-0 bg-transparent p-0 focus-within:border-transparent focus-within:ring-0 has-data-[slot=combobox-chip]:px-0 dark:bg-transparent"
          >
            {people.map((p) => (
              <Tooltip key={p.address.toLowerCase()}>
                <TooltipTrigger asChild>
                  <ComboboxChip
                    showRemove={false}
                    aria-label={personLine(p)}
                    className={cn('h-5.5 max-w-full gap-0.5 rounded-md pr-0.5 pl-2', !isAddress(p.address) && 'bg-destructive/10 text-destructive')}
                  >
                    <span className="truncate">{personName(p)}</span>
                    <Button variant="ghost" size="icon-2xs" aria-label={`Remove ${personName(p)}`} onClick={() => onChange(people.filter((x) => x !== p))}>
                      <XIcon />
                    </Button>
                  </ComboboxChip>
                </TooltipTrigger>
                <TooltipContent>{personLine(p)}</TooltipContent>
              </Tooltip>
            ))}
            <ComboboxChipsInput
              ref={input}
              aria-label={name}
              aria-invalid={!!error || undefined}
              className="h-5.5 min-w-16 bg-transparent text-sm"
              onKeyDown={(e) => {
                const words = text.trim()
                if (!words) return
                if ((e.key === ',' || e.key === ';') && !quoting) {
                  e.preventDefault()
                  commit()
                } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !(open && suggestions.length && highlighted.current)) {
                  e.preventDefault()
                  commit()
                } else if (e.key === 'Tab' && !e.shiftKey) {
                  commit()
                }
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text')
                if (!/[,;\n]/.test(pasted) && parsePeople(pasted).length < 2) return
                e.preventDefault()
                commit(text + pasted)
              }}
              onBlur={() => {
                if (text.trim()) commit()
              }}
            />
          </ComboboxChips>
          <ComboboxContent anchor={anchor} className="w-105">
            <ComboboxList>
              {suggestions.map((p, index) => (
                <ComboboxItem key={p.address.toLowerCase()} value={p} index={index} className="gap-2">
                  <span className={cn('truncate', p.name && 'max-w-1/2 flex-none')}>{personName(p)}</span>
                  {p.name && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{p.address}</span>}
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        {right}
      </div>
      {error && (
        <p role="alert" className="border-b pt-1.5 pr-3 pb-2 pl-12 text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
