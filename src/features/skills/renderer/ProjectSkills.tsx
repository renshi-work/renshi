import { SparklesIcon } from 'lucide-react'
import type { ProjectSettings } from '../../../shared/core/projects'
import { SKILLS_PLUGIN, projectSkills, skillParameters, type AppSkill } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@renshi/design/components/card'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldTitle } from '@renshi/design/components/field'
import { DraftInput } from '@/settings/DraftInput'
import { saveSettings } from '@/hooks/use-settings'
import { useSkillSettings } from './use-skill-settings'

/**
 * The skills that apply to one project, with the project's values for their `{{placeholders}}`.
 * A placeholder with neither a value nor a default is flagged: the agent gets it unfilled.
 */
export function ProjectSkills({
  cwd,
  project,
  onManage
}: {
  cwd: string
  project: ProjectSettings
  /** Opens Settings → Skills. */
  onManage: () => void
}) {
  const settings = useSkillSettings()
  const skills = projectSkills(settings, cwd)
  const values = project.skillValues ?? {}

  // An empty value clears it (main drops blank values).
  const setValue = (skill: AppSkill, param: string, value: string) =>
    saveSettings({ type: 'skill.values', id: skill.id, project: cwd, values: { [param]: value } })

  return (
    <div className="flex flex-col gap-3">
      {skills.length === 0 && (
        <p className="text-sm text-muted-foreground">No skill applies to this project yet. Skills are shared across projects or limited to a few.</p>
      )}
      {skills.map((skill) => {
        const parameters = skillParameters(skill)
        const missing = parameters.filter((p) => !values[skill.id]?.[p.name]?.trim() && !p.default?.trim())
        return (
          <Card key={skill.id} size="sm">
            <CardHeader>
              <CardTitle><span className="block font-mono">{skill.name}</span></CardTitle>
              <CardDescription>{skill.description}</CardDescription>
              <CardAction className="flex items-center gap-1.5">
                {missing.length > 0 && (
                  <Badge variant="warning">
                    {missing.length} {missing.length === 1 ? 'value' : 'values'} not set
                  </Badge>
                )}
                <Badge variant="outline">
                  <span className="font-mono">/{SKILLS_PLUGIN}:{skill.name}</span>
                </Badge>
              </CardAction>
            </CardHeader>
            {parameters.length > 0 && (
              <CardContent>
                <FieldGroup className="gap-3">
                  {parameters.map((p) => {
                    const value = values[skill.id]?.[p.name] ?? ''
                    const unset = !value.trim() && !p.default?.trim()
                    return (
                      <Field key={p.name} orientation="horizontal" data-invalid={unset || undefined}>
                        <FieldContent>
                          <FieldTitle><span className="font-mono text-xs">{`{{${p.name}}}`}</span></FieldTitle>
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
                            onCommit={(v) => setValue(skill, p.name, v)}
                          />
                        </div>
                      </Field>
                    )
                  })}
                </FieldGroup>
              </CardContent>
            )}
          </Card>
        )
      })}
      <div>
        <Button variant="outline" size="sm" onClick={onManage}>
          <SparklesIcon data-icon="inline-start" />
          Manage skills…
        </Button>
      </div>
    </div>
  )
}
