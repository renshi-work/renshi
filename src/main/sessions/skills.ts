import { appSkills } from '../../features/apps/main'
import type { SkillSettings } from '../../features/skills/shared'
import type { SessionMeta } from '../../shared/core/sessions'
import { getSettings } from '../settings'

/**
 * The skills a session's chats can have: the user's and Renshi's, the installed apps', and those of the apps being built
 * in it. `icons`: with each app's logo, for the "/" menu.
 */
export function sessionSkills(session: Pick<SessionMeta, 'id' | 'project'>, options?: { icons?: boolean }): SkillSettings {
  return { ...getSettings(), appSkills: appSkills(session.id, { ...options, project: session.project }), chatgptSkills: [] }
}
