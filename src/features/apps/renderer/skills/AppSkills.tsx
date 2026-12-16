import { TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import type { SourceSkills } from '../../shared'
import { replacingSkill, skillEnabled } from '../../../skills/shared'
import { SkillRow, SkillRows, SkillScreen, useSkillSettings } from '../../../skills/renderer'

/**
 * The skills an app brings, in its Skills tab (its page in Settings, its preview): each with its switch, or why the
 * agents do not get it. One the user replaced by a copy shows, and opens, the copy. The one `open` (its id) fills the
 * page, whose way back reads `back`.
 */
export function AppSkills({
  found,
  open,
  onOpen,
  back,
  preview
}: {
  found: SourceSkills
  open: string | null
  onOpen: (id: string | null) => void
  back: string
  /** Being built: a skill is changed by asking the agent. */
  preview?: boolean
}) {
  const settings = useSkillSettings()
  const listed = found.skills.map(({ left, ...skill }) => ({ skill, left, copy: replacingSkill(settings, skill) }))
  const opened = listed.find(({ skill }) => skill.id === open)
  if (opened) {
    return <SkillScreen key={opened.skill.id} skill={opened.copy ?? opened.skill} replaces={opened.copy && opened.skill} duplicate={!preview} back={back} onBack={() => onOpen(null)} />
  }
  return (
    <div className="flex flex-col gap-3">
      {found.problems.length > 0 && (
        <Alert>
          <TriangleAlertIcon className="text-warning" />
          <AlertDescription>
            {found.problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </AlertDescription>
        </Alert>
      )}
      {listed.length > 0 && (
        <SkillRows>
          {listed.map(({ skill, left, copy }) => (
            <SkillRow key={skill.id} skill={copy ?? skill} on={skillEnabled(settings, copy ?? skill)} replaces={copy && skill} tag={false} left={left} onOpen={() => onOpen(skill.id)} />
          ))}
        </SkillRows>
      )}
    </div>
  )
}
