import { appSkills } from '../../features/apps/main'
import type { ChatgptSkills } from '../../features/skills/main'
import type { AppSkill, SkillSettings } from '../../features/skills/shared'
import type { SessionMeta } from '../../shared/core/sessions'
import { getSettings } from '../settings'

let chatgpt: Pick<ChatgptSkills, 'skills' | 'chatStarting'> | undefined

/** Gives the sessions the ChatGPT account's skills (index.ts, once at launch). */
export function setChatgptSkills(source: Pick<ChatgptSkills, 'skills' | 'chatStarting'>) {
  chatgpt = source
}

/** The ChatGPT account's skills, the copy on disk (none when Codex is not on its ChatGPT sign-in). */
export const chatgptSkills = (): AppSkill[] => chatgpt?.skills() ?? []

/** A chat's agent starts with the copy on disk: an old one is read again, without waiting. */
export const freshenChatgptSkills = () => chatgpt?.chatStarting()

/**
 * The skills a session's chats can have: the user's and Renshi's, the ChatGPT account's, the installed apps', and those
 * of the apps being built in it. `icons`: with each app's logo, for the "/" menu.
 */
export function sessionSkills(session: Pick<SessionMeta, 'id' | 'project'>, options?: { icons?: boolean }): SkillSettings {
  return { ...getSettings(), appSkills: appSkills(session.id, { ...options, project: session.project }), chatgptSkills: chatgptSkills() }
}
