import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, FolderIcon, TagIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import { TestLastResult } from './TestLastResult'
import { type LastResult, TEST_FILTER_LABELS, testFilterSummary, type TestFilterKey, type TestFilterOption, type TestFilters } from './lib'
import { cn } from '@/lib/utils'

/**
 * The inside of the test filter popover. Without a `dimension` it lists the dimensions with what each is
 * set to; picking one shows its choices with how many tests each keeps. Typing at the top searches every
 * choice at once. A badge opens it on its own dimension, with no way back (`onDimension` absent).
 */
export function TestFilterMenu({
  filters,
  options,
  dimensions,
  dimension,
  onDimension,
  onChange
}: {
  filters: TestFilters
  options: Record<TestFilterKey, TestFilterOption[]>
  /** The dimensions worth offering, in order. */
  dimensions: TestFilterKey[]
  dimension: TestFilterKey | null
  onDimension?: (next: TestFilterKey | null) => void
  onChange: (next: TestFilters) => void
}) {
  const [search, setSearch] = useState('')
  const go = (next: TestFilterKey | null) => {
    setSearch('')
    onDimension?.(next)
  }
  const toggle = (key: TestFilterKey, value: string) => {
    const list = filters[key] as string[]
    onChange({
      ...filters,
      [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
    })
  }
  const optionItems = (key: TestFilterKey, searching: boolean) =>
    options[key].map((option) => (
      <OptionItem
        key={option.value}
        dimension={key}
        option={option}
        flat={searching}
        checked={(filters[key] as string[]).includes(option.value)}
        onSelect={() => toggle(key, option.value)}
      />
    ))

  if (!dimension) {
    const searching = search.trim() !== ''
    return (
      <Command>
        <CommandInput autoFocus value={search} onValueChange={setSearch} placeholder="Filter by…" />
        <CommandList>
          <CommandEmpty size="sm">Nothing matches.</CommandEmpty>
          {!searching ? (
            <CommandGroup>
              {dimensions.map((key) => (
                // The trailing svg is the item's own check mark, which a dimension row has no use for.
                <CommandItem key={key} value={`dimension:${key}`} keywords={[TEST_FILTER_LABELS[key]]} onSelect={() => go(key)} className="[&>svg:last-child]:hidden">
                  <DimensionIcon dimension={key} />
                  <span className="flex-1">{TEST_FILTER_LABELS[key]}</span>
                  <span className={cn('max-w-32 truncate text-xs', filters[key].length ? 'text-foreground' : 'text-muted-foreground')}>
                    {testFilterSummary(key, filters[key])}
                  </span>
                  <ChevronRightIcon className="text-muted-foreground" />
                </CommandItem>
              ))}
            </CommandGroup>
          ) : (
            dimensions.map((key) => (
              <CommandGroup key={key} heading={TEST_FILTER_LABELS[key]}>
                {optionItems(key, true)}
              </CommandGroup>
            ))
          )}
        </CommandList>
      </Command>
    )
  }

  const set = filters[dimension]
  return (
    <Command>
      {onDimension && (
        <div className="flex items-center gap-1 px-1 pt-1">
          <Button variant="quiet" size="xs" onClick={() => go(null)}>
            <ChevronLeftIcon data-icon="inline-start" />
            {TEST_FILTER_LABELS[dimension]}
          </Button>
        </div>
      )}
      <CommandInput
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder={`Search ${TEST_FILTER_LABELS[dimension].toLowerCase()}s`}
        // Backspace in the empty field goes back to the dimensions, as in Linear.
        onKeyDown={(e) => {
          if (e.key === 'Backspace' && !search && onDimension) {
            e.preventDefault()
            go(null)
          }
        }}
      />
      <CommandList>
        <CommandEmpty size="sm">Nothing matches.</CommandEmpty>
        <CommandGroup>{optionItems(dimension, search.trim() !== '')}</CommandGroup>
      </CommandList>
      {set.length > 0 && (
        <>
          <CommandSeparator />
          <div className="p-1">
            <Button variant="quiet" size="xs" className="w-full justify-start" onClick={() => onChange({ ...filters, [dimension]: [] })}>
              Clear {TEST_FILTER_LABELS[dimension].toLowerCase()} filter
            </Button>
          </div>
        </>
      )}
    </Command>
  )
}

function DimensionIcon({ dimension }: { dimension: TestFilterKey }) {
  if (dimension === 'results') return <CircleCheckIcon className="text-muted-foreground" />
  if (dimension === 'folders') return <FolderIcon className="text-muted-foreground" />
  return <TagIcon className="text-muted-foreground" />
}

/** A choice with its test count, checked when on. Folders sit indented as in the list, or as their full path while searching (`flat`). */
function OptionItem({
  dimension,
  option,
  flat,
  checked,
  onSelect
}: {
  dimension: TestFilterKey
  option: TestFilterOption
  flat: boolean
  checked: boolean
  onSelect: () => void
}) {
  // Nothing to find behind it: quiet until highlighted.
  const text = cn('text-xs', !option.count && !checked && 'text-muted-foreground group-data-selected/command-item:text-foreground')
  const label = dimension === 'folders' && flat ? (option.path ?? option.label) : option.label
  return (
    <CommandItem
      value={`${dimension}:${option.value}`}
      keywords={[option.label, option.path ?? '']}
      onSelect={onSelect}
      data-checked={checked}
      title={option.path}
    >
      {!flat && Array.from({ length: option.depth }, (_, i) => <span key={i} className="w-3 shrink-0" />)}
      {dimension === 'results' ? (
        <span className={cn('flex min-w-0 flex-1', text)}>
          <TestLastResult result={option.value as LastResult} variant="label" className="min-w-0 flex-1" />
        </span>
      ) : (
        <>
          {dimension === 'folders' ? <FolderIcon className="text-muted-foreground" /> : <TagIcon className="text-muted-foreground" />}
          <span className={cn('min-w-0 flex-1 truncate', text)}>{label}</span>
        </>
      )}
      <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>
    </CommandItem>
  )
}
