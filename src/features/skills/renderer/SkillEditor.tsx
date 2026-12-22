import { useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import type { ProjectScope } from '../../../shared/core/project-scope'
import { skillEnabled, skillNameProblem, skillParameters, skillSlug, type AppSkill, type SkillParameter } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Textarea } from '@renshi/design/components/textarea'
import { DeleteSkillDialog } from './DeleteSkillDialog'
import { SkillFiles } from './SkillFiles'
import { SkillSwitch } from './SkillRows'
import { SkillPageLayout } from './SkillPageLayout'
import { SkillProjects } from './SkillProjects'
import { SkillTag } from './SkillTag'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/**
 * One of the user's skills, or a new one: the same page as a skill to read, with fields, saved as a whole. A copy of a
 * built-in or app skill keeps its name, which is how it takes its place, and its files.
 */
export function SkillEditor({
  id,
  skill,
  from,
  scope: startScope,
  replaces,
  back,
  onBack
}: {
  id: string
  /** As saved; undefined until it is. */
  skill?: AppSkill
  /** A new skill starts as a copy of this one (Duplicate to customize). */
  from?: AppSkill
  /** A new skill's projects, until Create (a copy starts with its original's). */
  scope?: ProjectScope
  /** The built-in or app skill it takes the place of. */
  replaces?: AppSkill
  back: string
  onBack: () => void
}) {
  const settings = useSettings()
  const [draft, setDraft] = useState<AppSkill>(() => skill ?? { name: '', description: '', body: '', ...from, id, builtin: undefined, app: undefined })
  const [scope, setScope] = useState<ProjectScope | undefined>(startScope)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const edit = (patch: Partial<AppSkill>) => setDraft((d) => ({ ...d, ...patch }))

  const name = draft.name.trim()
  const slug = skillSlug(draft.name)
  // An empty name only disables saving.
  const nameError = name && skillNameProblem(settings.skills, id, name)
  const parameters = skillParameters(draft)
  const valid = !!name && !nameError && !!draft.description.trim() && !!draft.body.trim()
  const dirty = JSON.stringify(normalize(draft)) !== JSON.stringify(skill && normalize(skill))

  const save = async () => {
    setError('')
    try {
      await applySettings({ type: 'skill.save', skill: normalize(draft), ...(!skill && scope && { projects: scope }) })
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  const remove = async () => {
    // Projects' values for its parameters go with it (main/settings.ts).
    await applySettings({ type: 'skill.delete', id })
    onBack()
  }

  return (
    <SkillPageLayout
      back={back}
      onBack={onBack}
      title={skill || from ? (skill ?? draft).name || 'Untitled skill' : 'New skill'}
      tag={replaces && <SkillTag skill={draft} replaces={replaces} />}
      projects={<SkillProjects skill={{ id, name: draft.name.trim() }} draft={skill ? undefined : { scope, onChange: setScope }} />}
      actions={
        <>
          {skill && (
            <Button variant="quiet" size="icon-sm" aria-label="Delete skill" onClick={() => setDeleting(true)}>
              <Trash2Icon />
            </Button>
          )}
          <Button size="sm" disabled={!valid || !dirty} onClick={() => void save()}>
            {skill || from ? 'Save' : 'Create'}
          </Button>
          {skill && <SkillSwitch skill={skill} on={skillEnabled(settings, skill)} />}
        </>
      }
    >
      <FieldGroup>
        {error && <FieldError>{error}</FieldError>}
        {!replaces && (
          <Field data-invalid={!!nameError || undefined}>
            <FieldLabel htmlFor="skill-name">Name</FieldLabel>
            <Input
              id="skill-name"
              aria-invalid={!!nameError}
              autoFocus={!skill}
              placeholder="sign-in-as-customer"
              spellCheck={false}
              value={draft.name}
              onChange={(e) => edit({ name: e.target.value })}
            />
            {nameError && (
              <FieldError>
                <span className="flex flex-wrap items-center gap-x-2">
                  {nameError}
                  {slug && slug !== name && !skillNameProblem(settings.skills, id, slug) && (
                    <Button variant="link" size="inline-xs" onClick={() => edit({ name: slug })}>
                      Use {slug}
                    </Button>
                  )}
                </span>
              </FieldError>
            )}
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="skill-description">When to use it</FieldLabel>
          <Textarea
            id="skill-description"
            rows={2}
            placeholder="Sign in to the shop as the test customer. Use it whenever a task needs an account."
            value={draft.description}
            onChange={(e) => edit({ description: e.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="skill-body">Instructions</FieldLabel>
          <Textarea
            id="skill-body"
            rows={8}
            spellCheck={false}
            variant="mono"
            textSize="xs"
            placeholder="1. Open the sign-in page"
            value={draft.body}
            onChange={(e) => edit({ body: e.target.value })}
          />
          <FieldDescription>
            Write <code className="font-mono text-xs">{'{{name}}'}</code> for what differs from one project to another, such as an address: each project fills it in on its page.
          </FieldDescription>
        </Field>
        {parameters.length > 0 && (
          <Field>
            <FieldTitle>Parameters</FieldTitle>
            <div className="grid grid-cols-[minmax(8rem,auto)_1fr_1fr] items-center gap-2">
              <span className="text-xs text-muted-foreground">Placeholder</span>
              <span className="text-xs text-muted-foreground">Description</span>
              <span className="text-xs text-muted-foreground">Default</span>
              {parameters.map((p) => (
                <ParameterRow
                  key={p.name}
                  parameter={p}
                  onChange={(patch) => edit({ parameters: parameters.map((other) => (other.name === p.name ? { ...other, ...patch } : other)) })}
                />
              ))}
            </div>
          </Field>
        )}
      </FieldGroup>
      <SkillFiles files={draft.files} />
      <DeleteSkillDialog skill={deleting ? (skill ?? null) : null} replaces={replaces} onDelete={remove} onClose={() => setDeleting(false)} />
    </SkillPageLayout>
  )
}

function ParameterRow({
  parameter,
  onChange
}: {
  parameter: SkillParameter
  onChange: (patch: Partial<SkillParameter>) => void
}) {
  return (
    <>
      <FieldContent className="min-w-0">
        <FieldTitle className="max-w-full">
          <span className="truncate font-mono text-xs">{`{{${parameter.name}}}`}</span>
        </FieldTitle>
      </FieldContent>
      <Input
        aria-label={`Description of ${parameter.name}`}
        placeholder="What to fill in"
        value={parameter.description ?? ''}
        onChange={(e) => onChange({ description: e.target.value })}
      />
      <Input
        aria-label={`Default of ${parameter.name}`}
        variant="mono"
        placeholder="Optional"
        spellCheck={false}
        value={parameter.default ?? ''}
        onChange={(e) => onChange({ default: e.target.value })}
      />
    </>
  )
}

/** Trimmed, with only the parameters still in the body that carry a description or default. */
function normalize(skill: AppSkill): AppSkill {
  const parameters = skillParameters(skill)
    .map((p) => ({ name: p.name, description: p.description?.trim() || undefined, default: p.default?.trim() || undefined }))
    .filter((p) => p.description || p.default)
  return {
    id: skill.id,
    name: skill.name.trim(),
    description: skill.description.trim(),
    body: skill.body,
    parameters: parameters.length ? parameters : undefined,
    files: skill.files
  }
}
