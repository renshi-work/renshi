import { XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup } from '@renshi/design/components/button-group'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { TestFilterMenu } from './TestFilterMenu'
import {
  EMPTY_TEST_FILTERS,
  hasTestFilters,
  TEST_FILTER_KEYS,
  TEST_FILTER_LABELS,
  testFilterSummary,
  type TestFilterKey,
  type TestFilterOption,
  type TestFilters
} from './lib'

/**
 * The active filters as chips ("Folder | is | checkout | ×"): a click on one reopens its values, the cross
 * removes it. Then a way to clear them all.
 */
export function TestCaseFilterBadges({
  filters,
  options,
  onChange
}: {
  filters: TestFilters
  options: Record<TestFilterKey, TestFilterOption[]>
  onChange: (next: TestFilters) => void
}) {
  if (!hasTestFilters(filters)) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5">
      {TEST_FILTER_KEYS.filter((key) => filters[key].length > 0).map((key) => (
        <FilterBadge key={key} dimension={key} filters={filters} options={options} onChange={onChange} />
      ))}
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => onChange({ ...EMPTY_TEST_FILTERS, query: filters.query })}>
        Clear all
      </Button>
    </div>
  )
}

function FilterBadge({
  dimension,
  filters,
  options,
  onChange
}: {
  dimension: TestFilterKey
  filters: TestFilters
  options: Record<TestFilterKey, TestFilterOption[]>
  onChange: (next: TestFilters) => void
}) {
  const values = filters[dimension]
  const label = TEST_FILTER_LABELS[dimension]
  return (
    <Popover>
      <ButtonGroup className="max-w-full min-w-0">
        <PopoverTrigger asChild>
          <Button variant="outline" size="xs" className="min-w-0" title={`Change the ${label.toLowerCase()} filter`}>
            <span>{label}</span>
            <span aria-hidden className="w-px self-stretch bg-input" />
            <span className="font-normal text-muted-foreground">{values.length === 1 ? 'is' : 'is any of'}</span>
            <span aria-hidden className="w-px self-stretch bg-input" />
            <span className="min-w-0 truncate font-normal">{testFilterSummary(dimension, values)}</span>
          </Button>
        </PopoverTrigger>
        <Button variant="outline" size="icon-xs" aria-label={`Remove the ${label.toLowerCase()} filter`} onClick={() => onChange({ ...filters, [dimension]: [] })}>
          <XIcon />
        </Button>
      </ButtonGroup>
      <PopoverContent align="start" className="w-72 gap-0 p-0">
        <TestFilterMenu filters={filters} options={options} dimensions={[dimension]} dimension={dimension} onChange={onChange} />
      </PopoverContent>
    </Popover>
  )
}
