import { SearchIcon, SearchXIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { SkillFilter } from './SkillFilter'
import { NO_SKILL_FILTERS, type SkillFilterKey, type SkillFilterOption, type SkillFilters } from './skill-list'

/** A list of skills' search and filters (Settings → Skills, a project's Skills tab). */
export function SkillSearch({
  filters,
  options,
  onChange
}: {
  filters: SkillFilters
  options: Record<SkillFilterKey, SkillFilterOption[]>
  onChange: (filters: SkillFilters) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <InputGroup className="h-7 w-48">
        <InputGroupAddon>
          <SearchIcon className="size-3.5" />
        </InputGroupAddon>
        <InputGroupInput aria-label="Search skills" placeholder="Search skills" spellCheck={false} value={filters.query} onChange={(e) => onChange({ ...filters, query: e.target.value })} />
        {filters.query && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Clear the search" onClick={() => onChange({ ...filters, query: '' })}>
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      <SkillFilter filters={filters} options={options} onChange={onChange} />
    </div>
  )
}

/** What a list of skills shows when the search and filters keep none. */
export function NoSkillMatches({ onClear }: { onClear: (filters: SkillFilters) => void }) {
  return (
    <Empty className="py-20">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon />
        </EmptyMedia>
        <EmptyTitle>No skill matches</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={() => onClear(NO_SKILL_FILTERS)}>
          Clear search and filters
        </Button>
      </EmptyContent>
    </Empty>
  )
}
