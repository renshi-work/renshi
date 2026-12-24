import { useState } from 'react'
import { CopyIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Separator } from '@renshi/design/components/separator'
import { replacedSkill, replacingSkill, skillEnabled, withServerNames, type AppSkill } from '../shared'
import { SkillEditor } from './SkillEditor'
import { SkillFiles } from './SkillFiles'
import { SkillPageLayout } from './SkillPageLayout'
import { SkillProjects } from './SkillProjects'
import { SkillSwitch } from './SkillRows'
import { SkillTag } from './SkillTag'
import { useSkillSettings } from './use-skill-settings'
import { MarkdownContent } from '@/components/MarkdownContent'

/**
 * One skill as a full page, the same wherever it was opened from (Settings → Skills, its app's page, its preview), which
 * `back` names. A built-in or an app's is there to read; Duplicate to customize turns the page into the user's copy of
 * it, under the same name. One of the user's own, or a new one (no `skill`), has fields.
 */
export function SkillScreen({
  skill,
  replaces,
  duplicate = true,
  back,
  onBack
}: {
  /** Undefined for a new skill. */
  skill?: AppSkill
  /** The skill a copy replaces, when it is an app's being built: the settings know only installed ones. */
  replaces?: AppSkill
  /** False in a preview: its skills are changed by asking the agent. */
  duplicate?: boolean
  back: string
  onBack: () => void
}) {
  const settings = useSkillSettings()
  // A new skill, or a copy of the one shown: not saved until the user says so.
  const [draft, setDraft] = useState<{ id: string; from?: AppSkill } | null>(() => (skill ? null : { id: crypto.randomUUID() }))
  const shipped = !!skill && (!!skill.builtin || !!skill.app)
  const id = draft?.id ?? (skill && (shipped ? replacingSkill(settings, skill)?.id : skill.id))
  const own = settings.skills.find((s) => s.id === id)
  const original = own ? (replaces ?? replacedSkill(settings, own)) : draft?.from

  if (draft || own) {
    return <SkillEditor key={id} id={id!} skill={own} from={draft?.from} scope={draft?.from && settings.skillProjects?.[draft.from.id]} replaces={original} back={back} onBack={onBack} />
  }
  if (!skill) return null
  // As its agents read it: an app's servers by the names they know.
  const named = (text: string) => withServerNames(text, skill.name)
  return (
    <SkillPageLayout
      back={back}
      onBack={onBack}
      title={skill.name}
      tag={<SkillTag skill={skill} />}
      projects={<SkillProjects skill={skill} />}
      actions={
        <>
          {duplicate && (
            <Button variant="outline" size="sm" onClick={() => setDraft({ id: crypto.randomUUID(), from: skill })}>
              <CopyIcon data-icon="inline-start" />
              Duplicate to customize
            </Button>
          )}
          <SkillSwitch skill={skill} on={skillEnabled(settings, skill)} />
        </>
      }
    >
      <p className="max-w-xl text-sm/relaxed text-muted-foreground">{skill.description}</p>
      <Separator />
      <MarkdownContent text={named(skill.body)} className="text-sm" />
      <SkillFiles files={Object.fromEntries(Object.entries(skill.files ?? {}).map(([path, text]) => [path, named(text)]))} />
    </SkillPageLayout>
  )
}
