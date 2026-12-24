import { useEffect, useState } from 'react'
import { PlusIcon, SparklesIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { SkillRow, SkillRows } from './SkillRows'
import { SkillScreen } from './SkillScreen'
import { NoSkillMatches, SkillSearch } from './SkillSearch'
import { NO_SKILL_FILTERS, filterSkills, listedSkills, onlyYours, skillFilterOptions, type SkillFilters } from './skill-list'
import { useSkillSettings } from './use-skill-settings'

/**
 * Settings → Skills: every skill in one list (the user's, Renshi's, the installed apps'), its tag saying where it comes
 * from, with a search and filters. One opens as a page of its own, as a `skill:<id>` target does (a skill link in the
 * chat). The list is the search anchor (`skills`). Changes are settings actions, shared with the agent's skill tools.
 */
export function SkillsSettings({ target }: { target?: { id: string; nonce: number } }) {
  const settings = useSkillSettings()
  const [open, setOpen] = useState<string | null>(null)
  const [filters, setFilters] = useState<SkillFilters>(NO_SKILL_FILTERS)

  useEffect(() => {
    // A link opens its skill (adjusting state to the new target).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target?.id.startsWith('skill:')) setOpen(target.id.slice('skill:'.length))
  }, [target])

  const all = listedSkills(settings)
  // A link to a skill the user has since replaced by a copy opens the copy.
  const opened = all.find(({ skill, replaces }) => skill.id === open || replaces?.id === open)
  if (open === 'new' || opened) return <SkillScreen key={open} skill={opened?.skill} back="Skills" onBack={() => setOpen(null)} />

  const shown = filterSkills(all, filters)
  const newSkill = (
    <Button size="sm" onClick={() => setOpen('new')}>
      <PlusIcon data-icon="inline-start" />
      New skill
    </Button>
  )
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-8 pt-8 pb-16">
      <div className="flex items-center gap-4">
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">Skills</h1>
        {newSkill}
      </div>
      <SkillSearch filters={filters} options={skillFilterOptions(all, filters, settings)} onChange={setFilters} />
      <div id="setting-skills" className="scroll-mt-6 rounded-xl transition-colors duration-700">
        {shown.length > 0 ? (
          <SkillRows>
            {shown.map(({ skill, on, replaces }) => (
              <SkillRow key={skill.id} skill={skill} on={on} replaces={replaces} onOpen={() => setOpen(skill.id)} />
            ))}
          </SkillRows>
        ) : onlyYours(filters) ? (
          <Empty className="py-20">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SparklesIcon />
              </EmptyMedia>
              <EmptyTitle>No skills of your own yet</EmptyTitle>
              <EmptyDescription>Write what your agents should do for something you ask often.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>{newSkill}</EmptyContent>
          </Empty>
        ) : (
          <NoSkillMatches onClear={setFilters} />
        )}
      </div>
    </div>
  )
}
