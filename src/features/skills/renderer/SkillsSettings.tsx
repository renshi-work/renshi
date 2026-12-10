import { useEffect, useState } from 'react'
import { ChevronRightIcon, PlusIcon, SparklesIcon, Trash2Icon } from 'lucide-react'
import { BUILTIN_SKILLS, SKILL_NAME, replacingSkill, skillEnabled, skillPlaceholders, type AppSkill } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Switch } from '@renshi/design/components/switch'
import { DeleteSkillDialog } from './DeleteSkillDialog'
import { SettingRows, SettingsPage } from '@/settings/SettingsPage'
import { SkillEditor } from './SkillEditor'
import { applySettings, saveSettings, useSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

/**
 * The app's skill library: the user's skills, then the built-in ones (read-only, with a switch;
 * a user skill of the same name replaces one), and an editor that takes the page over for one
 * skill. The list is the search anchor (`skills`). Changes are settings actions (shared with the
 * agent's skill tools); a `skill:<id>` target (a skill link in the chat) opens that skill.
 */
export function SkillsSettings({ target }: { target?: { id: string; nonce: number } }) {
  const settings = useSettings()
  const skills = settings.skills ?? []
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [template, setTemplate] = useState<AppSkill | undefined>(undefined)
  const [deleting, setDeleting] = useState<AppSkill | null>(null)

  useEffect(() => {
    // A link opens its skill (adjusting state to the new target).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target?.id.startsWith('skill:')) setEditing(target.id.slice('skill:'.length))
  }, [target])

  const save = async (skill: AppSkill) => {
    await applySettings({ type: 'skill.save', skill })
    setEditing(null)
    setTemplate(undefined)
  }
  const remove = async (skill: AppSkill) => {
    // Projects' values for its parameters go with it (main/settings/skills.ts).
    await applySettings({ type: 'skill.delete', id: skill.id })
    setDeleting(null)
    if (editing === skill.id) setEditing(null)
  }
  const setEnabled = (skill: AppSkill, enabled: boolean) => saveSettings({ type: 'skill.enable', id: skill.id, enabled })
  const duplicate = (builtin: AppSkill) => {
    setTemplate(builtin)
    setEditing('new')
  }
  const openNew = () => {
    setTemplate(undefined)
    setEditing('new')
  }

  const current = editing && editing !== 'new' ? [...skills, ...BUILTIN_SKILLS].find((s) => s.id === editing) : undefined
  if (editing === 'new' || current) {
    return (
      <>
        <SkillEditor
          key={editing}
          skill={current}
          template={template}
          // A copy may take the built-in's name: that is how it replaces it.
          taken={skills.filter((s) => s.id !== current?.id).map((s) => s.name)}
          onSave={save}
          onCancel={() => {
            setEditing(null)
            setTemplate(undefined)
          }}
          onDelete={current && !current.builtin ? () => setDeleting(current) : undefined}
          onDuplicate={current?.builtin ? () => duplicate(current) : undefined}
        />
        <DeleteSkillDialog skill={deleting} onDelete={remove} onClose={() => setDeleting(null)} />
      </>
    )
  }

  return (
    <>
      <SettingsPage
        title="Skills"
        description="Instructions the agent loads only when it needs them, for things you do often: signing in as a given user, resetting test data, filing a bug the way your team wants. Each skill is one markdown file; the agent sees its description and decides from that, or you call it from the chat. Changes reach a session when its agent next starts."
        actions={
          skills.length > 0 && (
            <Button size="sm" onClick={openNew}>
              <PlusIcon data-icon="inline-start" />
              New skill
            </Button>
          )
        }
      >
        <div id="setting-skills" className="-mx-3 flex scroll-mt-6 flex-col gap-6 rounded-lg px-3 py-2 transition-colors duration-700">
          {skills.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SparklesIcon />
                </EmptyMedia>
                <EmptyTitle>No skills of your own yet</EmptyTitle>
                <EmptyDescription>
                  A skill is a reusable set of instructions with a short description of when to use it. Write{' '}
                  <code className="font-mono text-xs">{'{{placeholders}}'}</code> for anything that differs per project, such as a
                  test account, and each project fills them in. Claude runs a skill as{' '}
                  <code className="font-mono text-xs">/renshi:name</code>, Codex as <code className="font-mono text-xs">$name</code>, Copilot and DeepSeek as{' '}
                  <code className="font-mono text-xs">/name</code>.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={openNew}>
                  <PlusIcon data-icon="inline-start" />
                  New skill
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <SettingRows>
              {skills.map((skill) => (
                <SkillRow
                  key={skill.id}
                  skill={skill}
                  enabled={skillEnabled(settings, skill)}
                  onEnabledChange={(v) => setEnabled(skill, v)}
                  onEdit={() => setEditing(skill.id)}
                  onDelete={() => setDeleting(skill)}
                />
              ))}
            </SettingRows>
          )}
          <section className="flex flex-col gap-1">
            <h3 className="flex items-center gap-2 px-3 text-xs font-medium text-muted-foreground">
              Built-in
              <span className="font-normal">· shipped with the app, read-only; a skill of yours with the same name replaces one</span>
            </h3>
            <SettingRows>
              {BUILTIN_SKILLS.map((skill) => {
                const replacedBy = replacingSkill(settings, skill)
                return (
                  <SkillRow
                    key={skill.id}
                    skill={skill}
                    enabled={skillEnabled(settings, skill)}
                    replacedBy={replacedBy}
                    onEnabledChange={(v) => setEnabled(skill, v)}
                    onEdit={() => setEditing(skill.id)}
                  />
                )
              })}
            </SettingRows>
          </section>
        </div>
      </SettingsPage>
      <DeleteSkillDialog skill={deleting} onDelete={remove} onClose={() => setDeleting(null)} />
    </>
  )
}

function SkillRow({
  skill,
  enabled,
  replacedBy,
  onEnabledChange,
  onEdit,
  onDelete
}: {
  skill: AppSkill
  enabled: boolean
  /** Built-ins: the user skill with the same name, which takes its place. */
  replacedBy?: AppSkill
  onEnabledChange: (enabled: boolean) => void
  onEdit: () => void
  onDelete?: () => void
}) {
  const valid = SKILL_NAME.test(skill.name)
  const parameters = skillPlaceholders(skill.body).length
  const scope = skill.projects?.length ? `${skill.projects.length} ${skill.projects.length === 1 ? 'project' : 'projects'}` : 'All projects'
  const dimmed = !!replacedBy || !enabled
  return (
    <div className="group/row -mx-3 flex items-center gap-1 rounded-lg hover:bg-muted/50 has-focus-visible:bg-muted/50">
      <button
        type="button"
        onClick={onEdit}
        className="flex min-w-0 flex-1 cursor-default items-center gap-4 rounded-lg px-3 py-3.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className={cn('flex min-w-0 flex-1 flex-col gap-1', dimmed && 'opacity-60')}>
          <span className="flex items-center gap-2">
            <span className="truncate font-mono text-sm font-medium">{skill.name || 'Untitled skill'}</span>
            {skill.builtin && <Badge variant="secondary">Built-in</Badge>}
            {replacedBy && <Badge variant="outline">Replaced by your skill</Badge>}
            {!valid && <Badge variant="warning">Invalid name</Badge>}
            {!skill.description.trim() && <Badge variant="warning">No description</Badge>}
          </span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{skill.description || 'Say when the agent should use it.'}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline">{scope}</Badge>
            {parameters > 0 && (
              <Badge variant="outline">
                {parameters} {parameters === 1 ? 'parameter' : 'parameters'}
              </Badge>
            )}
            {skill.builtin && <Badge variant="outline">Writes an artifact</Badge>}
          </span>
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <Switch
        checked={enabled && !replacedBy}
        disabled={!!replacedBy}
        aria-label={`${skill.name} enabled`}
        title={replacedBy ? 'Replaced by your skill of the same name' : enabled ? 'On for new sessions' : 'Off: the agent does not get this skill'}
        onCheckedChange={onEnabledChange}
        onClick={(e) => e.stopPropagation()}
      />
      {onDelete ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="mr-2 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
          title="Delete skill"
          aria-label="Delete skill"
          onClick={onDelete}
        >
          <Trash2Icon />
        </Button>
      ) : (
        <span className="mr-2 size-7" aria-hidden />
      )}
    </div>
  )
}
