import { Badge } from '@renshi/design/components/badge'
import { AppTile } from '@/components/AppTile'
import type { AppSkill } from '../shared'

/** Whose skill a built-in or an app's is: "Testing", "Renshi". */
export const skillOwner = (skill: AppSkill) => skill.app?.name ?? 'Renshi'

/** Where a skill comes from: its app, or Built-in. One of the user's own has none, a copy says whose it replaces. */
export function SkillTag({ skill, replaces }: { skill: AppSkill; replaces?: AppSkill }) {
  if (replaces) return <Badge variant="outline">Replaces {skillOwner(replaces)}&apos;s</Badge>
  if (skill.builtin) return <Badge variant="secondary">Built-in</Badge>
  if (!skill.app) return null
  return (
    <Badge variant="secondary">
      <AppTile icon={skill.app.icon} name={skill.app.name} size="xs" />
      {skill.app.name}
    </Badge>
  )
}
