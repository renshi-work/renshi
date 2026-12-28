import { defineContract } from '../../../shared/ipc-contract'
import type { ChatgptSkillsCalls, ChatgptSkillsEvents } from './types'

export type * from './types'
export {
  MAX_SKILL_NAME,
  OWN_SKILL_NAME,
  SKILLS_PLUGIN,
  SKILL_NAME,
  allSkills,
  appSkillId,
  chatgptSkillId,
  hasOwnSkill,
  isAppSkillId,
  isChatgptSkillId,
  isReadOnlySkill,
  projectSkills,
  renderSkill,
  replacedSkill,
  replacingSkill,
  skillAppliesTo,
  skillClash,
  skillClashReason,
  skillEnabled,
  skillFolder,
  skillMarkdown,
  skillNameProblem,
  skillParameters,
  skillPlaceholders,
  skillPrefix,
  skillSlug,
  withServerNames
} from './skills'
export { BUILTIN_SKILLS, isBuiltinSkill } from './builtin-skills'

export const chatgptSkillsContract = defineContract<ChatgptSkillsCalls, ChatgptSkillsEvents>('chatgptSkills', {
  calls: { list: 'invoke', refresh: 'invoke' },
  events: { changed: true }
})
