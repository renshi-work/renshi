import { useState } from 'react'
import { ListFilterIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { TestFilterMenu } from './TestFilterMenu'
import { countTestFilters, type TestFilterKey, type TestFilterOption, type TestFilters } from './lib'

/**
 * The Filter button of the test list: the dimensions a test can be narrowed by (what it last did, its
 * folder, its tags), each showing what it is set to; open one to tick its values. The list updates right away.
 */
export function TestCaseFilters({
  filters,
  options,
  dimensions,
  onChange
}: {
  filters: TestFilters
  options: Record<TestFilterKey, TestFilterOption[]>
  dimensions: TestFilterKey[]
  onChange: (next: TestFilters) => void
}) {
  const [open, setOpen] = useState(false)
  const [dimension, setDimension] = useState<TestFilterKey | null>(null)
  const count = countTestFilters(filters)

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setDimension(null)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant={count ? 'secondary' : 'ghost'} size="sm" aria-label="Filter the tests">
          <ListFilterIcon data-icon="inline-start" />
          Filter
          {count > 0 && (
            <Badge variant="default" className="h-4 min-w-4 px-1 tabular-nums">
              {count}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0 p-0">
        <TestFilterMenu filters={filters} options={options} dimensions={dimensions} dimension={dimension} onDimension={setDimension} onChange={onChange} />
      </PopoverContent>
    </Popover>
  )
}
