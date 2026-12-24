import { useState } from 'react'
import { SparklesIcon } from 'lucide-react'
import type { ProjectSettings } from '../../../shared/core/projects'
import { skillParameters, type AppSkill } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldTitle } from '@renshi/design/components/field'
import { Switch } from '@renshi/design/components/switch'
import { DraftInput } from '@/settings/DraftInput'
import { saveSettings } from '@/hooks/use-settings'
import { SkillRow, SkillRows } from './SkillRows'
import { SkillScreen } from './SkillScreen'
import { NoSkillMatches, SkillSearch } from './SkillSearch'
import { NO_SKILL_FILTERS, filterSkills, projectListedSkills, skillFilterOptions, unsetParameters, type SkillFilters } from './skill-list'
import { useAppProjects } from './use-app-projects'
import { useSkillSettings } from './use-skill-settings'

/**
 * A project's Skills tab: every skill, as Settings → Skills lists them, with a switch for this project (`skill.project`,
 * live under All projects). A skill off everywhere says Off instead; one off here is dimmed. Under a skill on here,
 * the project's values for its `{{placeholders}}`; one with neither a value nor a default is flagged (the agent gets it
 * unfilled). A row opens the skill's page in the tab, its way back named after the project.
 */
export function ProjectSkills({
  cwd,
  name,
  project,
  onManage
}: {
  cwd: string
  /** The project's name, for the way back from a skill. */
  name: string
  project: ProjectSettings
  /** Opens Settings → Skills. */
  onManage: () => void
}) {
  const settings = useSkillSettings()
  const all = projectListedSkills(settings, cwd, useAppProjects())
  const [filters, setFilters] = useState<SkillFilters>(NO_SKILL_FILTERS)
  const [open, setOpen] = useState<string | null>(null)
  const opened = all.find(({ skill }) => skill.id === open)
  if (opened) return <SkillScreen key={open} skill={opened.skill} back={name} onBack={() => setOpen(null)} />

  const shown = filterSkills(all, filters)
  return (
    <div className="flex flex-col gap-4">
      <SkillSearch filters={filters} options={skillFilterOptions(all, filters, settings)} onChange={setFilters} />
      {shown.length > 0 ? (
        <SkillRows>
          {shown.map(({ skill, on, enabled, replaces }) => {
            const unset = unsetParameters(skill, project).length
            return (
              <SkillRow
                key={skill.id}
                skill={skill}
                on={on}
                replaces={replaces}
                badge={on && unset > 0 && <Badge variant="warning">{unset} {unset === 1 ? 'value' : 'values'} not set</Badge>}
                control={
                  enabled ? (
                    <Switch
                      checked={on}
                      aria-label={`${skill.name} in this project`}
                      onCheckedChange={(next) => saveSettings({ type: 'skill.project', id: skill.id, project: cwd, on: next })}
                    />
                  ) : (
                    <span className="text-sm text-muted-foreground">Off</span>
                  )
                }
                onOpen={() => setOpen(skill.id)}
              >
                {on && <SkillValues cwd={cwd} skill={skill} project={project} />}
              </SkillRow>
            )
          })}
        </SkillRows>
      ) : (
        <NoSkillMatches onClear={setFilters} />
      )}
      <div>
        <Button variant="outline" size="sm" onClick={onManage}>
          <SparklesIcon data-icon="inline-start" />
          Manage skills…
        </Button>
      </div>
    </div>
  )
}

/** The values a project gives a skill's placeholders. An empty value clears it (main drops blank values). */
function SkillValues({ cwd, skill, project }: { cwd: string; skill: AppSkill; project: ProjectSettings }) {
  const parameters = skillParameters(skill)
  if (!parameters.length) return null
  const values = project.skillValues?.[skill.id] ?? {}
  return (
    <FieldGroup className="gap-3 px-4 pb-3">
      {parameters.map((p) => {
        const value = values[p.name] ?? ''
        const unset = !value.trim() && !p.default?.trim()
        return (
          <Field key={p.name} orientation="horizontal" data-invalid={unset || undefined}>
            <FieldContent>
              <FieldTitle>
                <span className="font-mono text-xs">{`{{${p.name}}}`}</span>
              </FieldTitle>
              {p.description && <FieldDescription>{p.description}</FieldDescription>}
            </FieldContent>
            <div className="flex items-center gap-2">
              {unset && <Badge variant="warning">Not set</Badge>}
              <DraftInput
                key={value}
                aria-label={`Value of ${p.name}`}
                className="w-56"
                value={value}
                placeholder={p.default?.trim() ? `Default: ${p.default}` : 'Not set'}
                onCommit={(v) => saveSettings({ type: 'skill.values', id: skill.id, project: cwd, values: { [p.name]: v } })}
              />
            </div>
          </Field>
        )
      })}
    </FieldGroup>
  )
}
