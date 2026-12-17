import { useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { SKILL_FILTERS, SKILL_FILTER_LABELS, type SkillFilterKey, type SkillFilterOption, type SkillFilters } from './skill-list'

/** The filters of Settings → Skills: one chip per filter set, then "+ Filter", whose left side picks the filter and whose right side its values. */
export function SkillFilter({
  filters,
  options,
  onChange
}: {
  filters: SkillFilters
  options: Record<SkillFilterKey, SkillFilterOption[]>
  onChange: (filters: SkillFilters) => void
}) {
  const [shown, setShown] = useState<SkillFilterKey>('sources')
  const toggle = (value: string) => {
    const before = filters[shown]
    onChange({ ...filters, [shown]: before.includes(value) ? before.filter((v) => v !== value) : [...before, value] })
  }
  return (
    <>
      {SKILL_FILTERS.filter((key) => filters[key].length).map((key) => (
        <span key={key} className="flex h-7 max-w-72 min-w-0 items-center gap-1 rounded-md bg-secondary pr-0.5 pl-2.5 text-sm">
          <span className="text-muted-foreground">{SKILL_FILTER_LABELS[key]}</span>
          <span className="truncate">
            {options[key]
              .filter((o) => filters[key].includes(o.value))
              .map((o) => o.label)
              .join(', ')}
          </span>
          <Button variant="ghost" size="icon-xs" aria-label={`Remove the ${SKILL_FILTER_LABELS[key].toLowerCase()} filter`} onClick={() => onChange({ ...filters, [key]: [] })}>
            <XIcon />
          </Button>
        </span>
      ))}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <PlusIcon data-icon="inline-start" />
            <span className="font-normal text-muted-foreground">Filter</span>
          </Button>
        </PopoverTrigger>
        {/* eslint-disable-next-line shadcn/no-restyle -- Two columns side by side, each with its own padding, edge to edge. */}
        <PopoverContent align="start" className="w-104 flex-row gap-0 p-0">
          <div className="flex w-32 shrink-0 flex-col gap-0.5 border-r p-1">
            {SKILL_FILTERS.map((key) => (
              <Button key={key} variant={key === shown ? 'secondary' : 'ghost'} size="sm" className="justify-start" aria-pressed={key === shown} onClick={() => setShown(key)}>
                <span className="font-normal">{SKILL_FILTER_LABELS[key]}</span>
                {filters[key].length > 0 && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{filters[key].length}</span>}
              </Button>
            ))}
          </div>
          <div className="flex max-h-72 min-w-0 flex-1 flex-col overflow-y-auto p-1">
            {options[shown].map(({ value, label, count }) => (
              <label key={value} className="flex min-h-8 shrink-0 items-center gap-2 rounded-md px-2 py-1 hover:bg-muted">
                <Checkbox checked={filters[shown].includes(value)} onCheckedChange={() => toggle(value)} />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>
              </label>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </>
  )
}
