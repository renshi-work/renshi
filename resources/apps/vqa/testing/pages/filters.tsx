import { useState, type ReactNode } from 'react'
import { Button, cn, Input, InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, Popover, PopoverContent, PopoverTrigger } from '@renshi/ui'
import { CheckIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'

/** A filter of + Filter: its values, each with how many it keeps. */
export interface FilterDef {
  name: string
  label: string
  values: { value: string; label: string; count: number; icon?: ReactNode }[]
}

/** Over this many values, a filter's column has its own search. */
const SEARCH_FROM = 10

/** The search field of a list: the × clears it. */
export function SearchField({ value, onChange, placeholder, inputRef }: { value: string; onChange: (value: string) => void; placeholder: string; inputRef?: (node: HTMLInputElement | null) => void }) {
  return (
    <InputGroup className="h-7 w-44 min-w-28 shrink">
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        className="text-xs"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          if (value) onChange('')
          else e.currentTarget.blur()
        }}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="Clear the search" onClick={() => onChange('')}>
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}

/**
 * The chips of the filters in use, then + Filter: a column of filters, a column of the open one's values. Values add up,
 * filters narrow; the list changes at each tick.
 */
export function FilterBar({
  defs,
  chosen,
  onChange,
  chip
}: {
  defs: FilterDef[]
  chosen: Record<string, string[]>
  onChange: (name: string, values: string[]) => void
  /** What a chip says of its values: "@discount +1". */
  chip: (name: string, values: string[]) => string
}) {
  const [open, setOpen] = useState<string | undefined>()
  const used = defs.filter((d) => chosen[d.name]?.length)
  return (
    <>
      {used.map((def) => (
        <div key={def.name} className="flex h-7 items-center rounded-md border bg-background text-xs">
          <FilterPopover defs={defs} chosen={chosen} onChange={onChange} at={def.name} open={open === `chip:${def.name}`} setOpen={(o) => setOpen(o ? `chip:${def.name}` : undefined)}>
            <button type="button" className="flex h-full items-center gap-1 rounded-l-md pl-2 pr-1 hover:bg-muted">
              <span className="text-muted-foreground">{def.label}</span>
              <span className="font-medium">{chip(def.name, chosen[def.name])}</span>
            </button>
          </FilterPopover>
          <button type="button" aria-label={`Remove the filter ${def.label}`} className="flex h-full items-center rounded-r-md px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onChange(def.name, [])}>
            <XIcon className="size-3" />
          </button>
        </div>
      ))}
      <FilterPopover defs={defs} chosen={chosen} onChange={onChange} open={open === 'add'} setOpen={(o) => setOpen(o ? 'add' : undefined)}>
        <Button variant="outline" size="xs" className="h-7 text-muted-foreground">
          <PlusIcon />
          Filter
        </Button>
      </FilterPopover>
    </>
  )
}

function FilterPopover({
  defs,
  chosen,
  onChange,
  at,
  open,
  setOpen,
  children
}: {
  defs: FilterDef[]
  chosen: Record<string, string[]>
  onChange: (name: string, values: string[]) => void
  at?: string
  open: boolean
  setOpen: (open: boolean) => void
  children: ReactNode
}) {
  const [current, setCurrent] = useState(at ?? defs[0]?.name)
  const [query, setQuery] = useState('')
  const def = defs.find((d) => d.name === current) ?? defs[0]
  const values = def?.values.filter((v) => !query.trim() || v.label.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const picked = new Set(chosen[def?.name ?? ''] ?? [])
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setCurrent(at ?? current)
          setQuery('')
        }
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-row gap-0 p-0">
        <div className="flex w-32 flex-col gap-0.5 border-r p-1">
          {defs.map((d) => (
            <button
              key={d.name}
              type="button"
              onClick={() => {
                setCurrent(d.name)
                setQuery('')
              }}
              className={cn('flex h-7 items-center justify-between rounded-md px-2 text-left text-xs hover:bg-muted', d.name === def?.name && 'bg-muted font-medium')}
            >
              {d.label}
              {chosen[d.name]?.length ? <span className="text-muted-foreground">{chosen[d.name].length}</span> : null}
            </button>
          ))}
        </div>
        {def && (
          <div className="flex w-60 flex-col p-1">
            {def.values.length > SEARCH_FROM && (
              <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${def.label.toLowerCase()}s`} aria-label={`Search ${def.label.toLowerCase()}s`} className="mb-1 h-7 text-xs" />
            )}
            <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
              {values.map((v) => {
                const on = picked.has(v.value)
                return (
                  <button
                    key={v.value}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    onClick={() => onChange(def.name, on ? [...picked].filter((p) => p !== v.value) : [...picked, v.value])}
                    className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-muted"
                  >
                    <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>{on && <CheckIcon className="size-3" />}</span>
                    {v.icon}
                    <span className="min-w-0 flex-1 truncate">{v.label}</span>
                    <span className="text-muted-foreground tabular-nums">{v.count}</span>
                  </button>
                )
              })}
              {!values.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">Nothing matches</p>}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
