import { useState } from 'react'
import { ArrowLeftIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import type { AgentProfile, ProfileTools, QuickPrompt } from '../../../shared/core/profiles'
import { Button } from '@renshi/design/components/button'
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Switch } from '@renshi/design/components/switch'
import { Textarea } from '@renshi/design/components/textarea'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { agentList } from '../../../features/agents/shared'

/** The app's tools a profile can turn on, with what each one brings. */
export const PROFILE_TOOLS: { key: keyof ProfileTools; label: string; description: string }[] = [
  {
    key: 'browser',
    label: 'Browser',
    description: 'The embedded browser the agent drives (Playwright), with captures, downloads and HTTP sign-in.'
  },
  {
    key: 'results',
    label: 'Test results',
    description: 'record_check and report_bug: the checks and bugs that make the findings report.'
  },
  {
    key: 'artifacts',
    label: 'Artifacts',
    description: 'Documents the agent writes for you to read, edit and comment on in the Artifacts tab.'
  }
]

const INSTRUCTIONS_PLACEHOLDER = `You are a technical writer working on this project's documentation.

# Approach
- Read the code before describing it.
- Write in short sentences and plain words.`

/**
 * One profile as a form that takes over the Profiles page: name, description, the instructions
 * the briefing starts with, the app's tools, and how an empty chat looks. Saved as a whole.
 */
export function ProfileEditor({
  profile,
  taken,
  onSave,
  onCancel,
  onDelete
}: {
  /** Undefined for a new profile. */
  profile?: AgentProfile
  /** Names of the other profiles (and "No agent"), which this one may not reuse. */
  taken: string[]
  onSave: (profile: AgentProfile) => void
  onCancel: () => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<AgentProfile>(
    () => profile ?? { id: crypto.randomUUID(), name: '', instructions: '', tools: { browser: false, results: false, artifacts: true } }
  )
  const edit = (patch: Partial<AgentProfile>) => setDraft((d) => ({ ...d, ...patch }))
  const prompts = draft.quickPrompts ?? []
  const setPrompts = (quickPrompts: QuickPrompt[]) => edit({ quickPrompts })

  const name = draft.name.trim()
  const nameError = name && taken.some((t) => t.trim().toLowerCase() === name.toLowerCase()) ? 'Another profile has this name.' : ''
  const valid = !!name && !nameError
  const dirty = JSON.stringify(normalize(draft)) !== JSON.stringify(profile && normalize(profile))

  return (
    <SettingsPage
      title={
        <span className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" title="Back to profiles" aria-label="Back to profiles" onClick={onCancel}>
            <ArrowLeftIcon />
          </Button>
          {profile ? profile.name || 'Untitled profile' : 'New profile'}
        </span>
      }
      actions={
        <>
          {onDelete && (
            <Button variant="ghost" size="icon-sm" title="Delete profile" aria-label="Delete profile" onClick={onDelete}>
              <Trash2Icon />
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" disabled={!valid || !dirty} onClick={() => onSave(normalize(draft))}>
            {profile ? 'Save' : 'Create profile'}
          </Button>
        </>
      }
    >
      <SettingRow id="profile-name" label="Name" description="Shown in the profile picker of the composer.">
        <div className="flex flex-col items-end gap-1">
          <Input
            aria-label="Profile name"
            aria-invalid={!!nameError}
            autoFocus={!profile}
            className="w-64"
            placeholder="Docs writer"
            value={draft.name}
            onChange={(e) => edit({ name: e.target.value })}
          />
          {nameError && <FieldError className="text-xs">{nameError}</FieldError>}
        </div>
      </SettingRow>
      <SettingRow id="profile-description" stacked label="Description" description="One line under the name in the picker.">
        <Input
          aria-label="Description"
          placeholder="Writes and reviews the project's documentation."
          value={draft.description ?? ''}
          onChange={(e) => edit({ description: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        id="profile-instructions"
        stacked
        label="Instructions"
        description="Markdown at the top of the agent's briefing: who it is, its job and how to approach it. The app adds what its tools are for, the session, the environment and the project's instructions after it. May be empty."
      >
        <Textarea
          aria-label="Instructions"
          rows={14}
          spellCheck={false}
          className="font-mono text-xs"
          placeholder={INSTRUCTIONS_PLACEHOLDER}
          value={draft.instructions}
          onChange={(e) => edit({ instructions: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        id="profile-tools"
        stacked
        label="Tools"
        description={`The app's own tools this profile gives the agent. Its coding tools, and the MCP servers and connectors you set up in ${agentList()}, are always there.`}
      >
        <FieldGroup className="gap-4">
          {PROFILE_TOOLS.map((tool) => (
            <Field key={tool.key} orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`profile-tool-${tool.key}`}>{tool.label}</FieldLabel>
                <FieldDescription>{tool.description}</FieldDescription>
              </FieldContent>
              <Switch
                id={`profile-tool-${tool.key}`}
                checked={draft.tools[tool.key]}
                onCheckedChange={(checked) => edit({ tools: { ...draft.tools, [tool.key]: checked } })}
              />
            </Field>
          ))}
        </FieldGroup>
      </SettingRow>
      <SettingRow
        id="profile-placeholder"
        stacked
        label="Placeholder"
        description="What the empty message box says, in the composer and when starting a session or a chat."
      >
        <Input
          aria-label="Placeholder"
          placeholder="Tell the agent what to write"
          value={draft.placeholder ?? ''}
          onChange={(e) => edit({ placeholder: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        id="profile-quick-prompts"
        stacked
        label="Quick prompts"
        description="Suggestions shown in an empty chat. A click puts the prompt in the message box."
      >
        {prompts.length > 0 && (
          <div className="flex flex-col gap-3">
            {prompts.map((q, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Input
                    aria-label={`Label of quick prompt ${i + 1}`}
                    className="w-64"
                    placeholder="Label"
                    value={q.label}
                    onChange={(e) => setPrompts(prompts.map((p, n) => (n === i ? { ...p, label: e.target.value } : p)))}
                  />
                  <Textarea
                    aria-label={`Prompt of quick prompt ${i + 1}`}
                    rows={2}
                    placeholder="The message it puts in the box"
                    value={q.prompt}
                    onChange={(e) => setPrompts(prompts.map((p, n) => (n === i ? { ...p, prompt: e.target.value } : p)))}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Remove quick prompt"
                  aria-label={`Remove quick prompt ${i + 1}`}
                  onClick={() => setPrompts(prompts.filter((_, n) => n !== i))}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
          </div>
        )}
        <Button variant="outline" size="sm" className="self-start" onClick={() => setPrompts([...prompts, { label: '', prompt: '' }])}>
          <PlusIcon data-icon="inline-start" />
          Add quick prompt
        </Button>
      </SettingRow>
    </SettingsPage>
  )
}

/** Trimmed, empty optional fields dropped, quick prompts without a label or prompt left out. */
function normalize(profile: AgentProfile): AgentProfile {
  const quickPrompts = (profile.quickPrompts ?? [])
    .map((q) => ({ label: q.label.trim(), prompt: q.prompt.trim() }))
    .filter((q) => q.label && q.prompt)
  return {
    id: profile.id,
    name: profile.name.trim(),
    description: profile.description?.trim() || undefined,
    instructions: profile.instructions.trim(),
    tools: { ...profile.tools },
    placeholder: profile.placeholder?.trim() || undefined,
    quickPrompts: quickPrompts.length ? quickPrompts : undefined
  }
}
