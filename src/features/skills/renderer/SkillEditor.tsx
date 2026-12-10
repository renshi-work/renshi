import { useState } from 'react'
import { ArrowLeftIcon, CopyIcon, LockIcon, Trash2Icon } from 'lucide-react'
import { SKILL_NAME, SKILLS_PLUGIN, skillParameters, skillSlug, type AppSkill, type SkillParameter } from '../shared'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { Field, FieldContent, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Textarea } from '@renshi/design/components/textarea'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { useProjects } from '@/hooks/use-projects'
import { projectName } from '@/lib/sessions'

const BODY_PLACEHOLDER = `1. Open {{app_url}}/login and sign in as {{admin_email}} (the password is in the ADMIN_PASSWORD variable).
2. Confirm the dashboard shows the "Admin" badge.
3. If sign-in fails, stop and report the error instead of retrying.`

/**
 * One skill as a form that takes over the Skills page: name, when to use it, the projects it
 * applies to, its markdown instructions and the parameters found in them. Saved as a whole.
 * A built-in skill opens read-only, with Duplicate as the way to customize it.
 */
export function SkillEditor({
  skill,
  template,
  taken,
  onSave,
  onCancel,
  onDelete,
  onDuplicate
}: {
  /** Undefined for a new skill. */
  skill?: AppSkill
  /** A new skill starts as a copy of this one (Duplicate to customize). */
  template?: AppSkill
  /** Names of the other skills, which this one may not reuse. */
  taken: string[]
  onSave: (skill: AppSkill) => void
  onCancel: () => void
  onDelete?: () => void
  /** Built-in skills: make an editable copy. */
  onDuplicate?: () => void
}) {
  const projects = useProjects()
  const readOnly = !!skill?.builtin
  const [draft, setDraft] = useState<AppSkill>(
    () =>
      skill ??
      (template
        ? { ...template, id: crypto.randomUUID(), builtin: undefined }
        : { id: crypto.randomUUID(), name: '', description: '', body: '', projects: undefined, parameters: undefined })
  )
  const edit = (patch: Partial<AppSkill>) => !readOnly && setDraft((d) => ({ ...d, ...patch }))

  const name = draft.name.trim()
  const slug = skillSlug(draft.name)
  // An empty name only disables saving.
  const nameError = !name
    ? ''
    : !SKILL_NAME.test(name)
      ? 'Lowercase letters, digits and single hyphens only.'
      : taken.includes(name)
        ? 'Another skill has this name.'
        : ''
  const parameters = skillParameters(draft)
  const chosen = draft.projects ?? []
  // Projects the skill names that are no longer open stay listed so they can be unchecked.
  const scopeProjects = [...projects.map((p) => p.path), ...chosen.filter((path) => !projects.some((p) => p.path === path))]
  const valid = !!name && !nameError && !!draft.description.trim() && !!draft.body.trim()
  const dirty = !readOnly && JSON.stringify(normalize(draft)) !== JSON.stringify(skill && normalize(skill))

  const editParameter = (param: string, patch: Partial<SkillParameter>) => {
    const list = parameters.map((p) => (p.name === param ? { ...p, ...patch } : p))
    edit({ parameters: list })
  }

  return (
    <SettingsPage
      title={
        <span className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" title="Back to skills" aria-label="Back to skills" onClick={onCancel}>
            <ArrowLeftIcon />
          </Button>
          {skill ? <span className="font-mono">{skill.name || 'Untitled skill'}</span> : 'New skill'}
          {readOnly && <Badge variant="secondary">Built-in</Badge>}
        </span>
      }
      actions={
        readOnly ? (
          <Button variant="outline" size="sm" onClick={onCancel}>
            Back
          </Button>
        ) : (
          <>
            {onDelete && (
              <Button variant="ghost" size="icon-sm" title="Delete skill" aria-label="Delete skill" onClick={onDelete}>
                <Trash2Icon />
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button size="sm" disabled={!valid || !dirty} onClick={() => onSave(normalize(draft))}>
              {skill ? 'Save' : 'Create skill'}
            </Button>
          </>
        )
      }
    >
      {readOnly && (
        <Alert className="mb-2">
          <LockIcon />
          <AlertTitle>Built-in skills can’t be edited</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span>
              Turn it off in the list, or duplicate it: a copy with the same name replaces it for every project, and you can change
              anything in the copy. Delete the copy and the built-in comes back.
            </span>
            {onDuplicate && (
              <Button size="sm" className="self-start" onClick={onDuplicate}>
                <CopyIcon data-icon="inline-start" />
                Duplicate to customize
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <SettingRow
        id="skill-name"
        label="Name"
        description={
          <>
            Lowercase words joined by hyphens. In the chat, Claude runs it as{' '}
            <code className="font-mono text-xs">
              /{SKILLS_PLUGIN}:{name || 'name'}
            </code>
            , Codex as <code className="font-mono text-xs">${name || 'name'}</code>, Copilot and DeepSeek as{' '}
            <code className="font-mono text-xs">/{name || 'name'}</code>.
          </>
        }
      >
        <div className="flex flex-col items-end gap-1">
          <Input
            aria-label="Skill name"
            aria-invalid={!!nameError}
            autoFocus={!skill}
            readOnly={readOnly}
            className="w-64 font-mono text-xs"
            placeholder="log-in-as-admin"
            spellCheck={false}
            value={draft.name}
            onChange={(e) => edit({ name: e.target.value })}
          />
          {nameError && <FieldError className="text-xs">{nameError}</FieldError>}
          {nameError && slug && slug !== name && SKILL_NAME.test(slug) && !taken.includes(slug) && (
            <Button variant="link" size="xs" className="h-auto p-0" onClick={() => edit({ name: slug })}>
              Use <span className="font-mono">{slug}</span>
            </Button>
          )}
        </div>
      </SettingRow>
      <SettingRow
        id="skill-description"
        stacked
        label="When to use it"
        description="The only part of the skill the agent sees before loading it, so say what it does and when it is the right tool: “Sign in to the app as the admin test user. Use it whenever a task needs admin pages.”"
      >
        <Textarea
          aria-label="Description"
          readOnly={readOnly}
          rows={2}
          placeholder="Sign in to the app as the admin test user. Use it whenever a task needs admin pages."
          value={draft.description}
          onChange={(e) => edit({ description: e.target.value })}
        />
      </SettingRow>
      <SettingRow id="skill-projects" stacked label="Projects" description="Sessions of these projects get the skill.">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          disabled={readOnly}
          value={draft.projects?.length ? 'chosen' : 'all'}
          onValueChange={(v) =>
            v && edit({ projects: v === 'all' ? undefined : chosen.length ? chosen : projects[0] ? [projects[0].path] : [] })
          }
        >
          <ToggleGroupItem value="all">All projects</ToggleGroupItem>
          <ToggleGroupItem value="chosen" disabled={!projects.length}>
            Chosen projects
          </ToggleGroupItem>
        </ToggleGroup>
        {!!draft.projects?.length && (
          <FieldGroup className="gap-2">
            {scopeProjects.map((path) => (
              <Field key={path} orientation="horizontal">
                <Checkbox
                  id={`skill-project-${path}`}
                  checked={chosen.includes(path)}
                  onCheckedChange={(checked) =>
                    edit({ projects: checked ? [...chosen, path] : chosen.filter((p) => p !== path) })
                  }
                />
                <FieldLabel htmlFor={`skill-project-${path}`} className="flex min-w-0 items-center gap-2 font-normal">
                  <span className="truncate">{projectName(path)}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground">{path}</span>
                </FieldLabel>
              </Field>
            ))}
          </FieldGroup>
        )}
      </SettingRow>
      <SettingRow
        id="skill-body"
        stacked
        label="Instructions"
        description={
          <>
            Markdown the agent follows once it loads the skill. Write <code className="font-mono text-xs">{'{{name}}'}</code> for
            anything that differs per project, such as a URL or a test account; each project fills these in on its settings
            page. Refer to secret variables by name rather than pasting values.
          </>
        }
      >
        <Textarea
          aria-label="Instructions"
          readOnly={readOnly}
          rows={14}
          spellCheck={false}
          className="font-mono text-xs"
          placeholder={BODY_PLACEHOLDER}
          value={draft.body}
          onChange={(e) => edit({ body: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        id="skill-parameters"
        stacked
        label="Parameters"
        description={
          parameters.length
            ? 'Found in the instructions. A description tells the person filling it in what to put there; a default is used when a project leaves it empty.'
            : 'None yet. Placeholders written as {{name}} in the instructions show up here.'
        }
      >
        {parameters.length > 0 && (
          <div className="grid grid-cols-[minmax(8rem,auto)_1fr_1fr] items-center gap-2">
            <span className="text-xs text-muted-foreground">Placeholder</span>
            <span className="text-xs text-muted-foreground">Description</span>
            <span className="text-xs text-muted-foreground">Default</span>
            {parameters.map((p) => (
              <ParameterRow key={p.name} parameter={p} readOnly={readOnly} onChange={(patch) => editParameter(p.name, patch)} />
            ))}
          </div>
        )}
      </SettingRow>
    </SettingsPage>
  )
}

function ParameterRow({
  parameter,
  readOnly,
  onChange
}: {
  parameter: SkillParameter
  readOnly?: boolean
  onChange: (patch: Partial<SkillParameter>) => void
}) {
  return (
    <>
      <FieldContent className="min-w-0">
        <FieldTitle className="truncate font-mono text-xs">{`{{${parameter.name}}}`}</FieldTitle>
      </FieldContent>
      <Input
        aria-label={`Description of ${parameter.name}`}
        readOnly={readOnly}
        className="text-xs"
        placeholder="What to fill in"
        value={parameter.description ?? ''}
        onChange={(e) => onChange({ description: e.target.value })}
      />
      <Input
        aria-label={`Default of ${parameter.name}`}
        readOnly={readOnly}
        className="font-mono text-xs"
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
    projects: skill.projects?.length ? skill.projects : undefined,
    parameters: parameters.length ? parameters : undefined
  }
}
