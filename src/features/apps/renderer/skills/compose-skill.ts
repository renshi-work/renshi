import { skillInvocation } from '../../../agents/shared'
import { SKILLS_PLUGIN, replacingSkill, skillAppliesTo, skillEnabled, type SkillSettings } from '../../../skills/shared'
import type { ProviderId } from '../../../../shared/core/agents'
import type { ChatId } from '../../../../shared/core/ids'
import type { AppSource, SourceSkills } from '../../shared'

/** The chat on screen, as writing a skill's call in it needs: its agent, its project, and whether it gets skills at all (not with "No profile"). */
export interface ComposeChat {
  id: ChatId
  provider: ProviderId
  project: string
  skills: boolean
}

/** What `composeSkill` reads and does: main's answer, the settings, core's chat. */
export interface ComposeSkillPorts {
  chat(): ComposeChat | null
  sourceSkills(source: AppSource): Promise<SourceSkills>
  settings(): Pick<SkillSettings, 'skills' | 'disabledSkills' | 'skillProjects'>
  /** In that chat's message box, before what is typed there. */
  write(chat: ChatId, text: string): void
}

/**
 * `composeSkill` of `@renshi/app`: the call of one of the app's own skills, then `text`, written in the message box of the
 * chat on screen. Never sent. `'off'` when its agent does not get the skill; undefined without a chat on screen.
 */
export async function composeSkill(ports: ComposeSkillPorts, source: AppSource, name: string, text?: string): Promise<'written' | 'off' | undefined> {
  const chat = ports.chat()
  if (!chat) return undefined
  const { skills } = await ports.sourceSkills(source)
  // Its own name is the end of its id (`app:<holder>:<skill>`).
  const skill = skills.find((s) => s.id.slice(s.id.lastIndexOf(':') + 1) === name)
  if (!skill) throw new Error(`This app has no skill named "${name}" (skills/${name}/SKILL.md).`)
  const settings = ports.settings()
  // The user's copy, when they made one, is what the agent gets under that name.
  const given = replacingSkill(settings, skill) ?? skill
  if (!chat.skills || skill.left || !skillEnabled(settings, given) || !skillAppliesTo(settings, given, chat.project)) return 'off'
  ports.write(chat.id, `${skillInvocation(chat.provider, skill.name, SKILLS_PLUGIN)} ${text?.trim() ? `${text.trim()} ` : ''}`)
  return 'written'
}
