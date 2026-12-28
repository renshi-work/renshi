import { BUILTIN_SKILLS } from './builtin-skills'
import type { ProjectSettings } from '../../../shared/core/projects'
import { appServerName } from '../../../shared/core/app-server-name'
import type { AppSkill, SkillParameter, SkillSettings, StoredSkills } from './types'

/** Name of the Claude plugin the app's skills are loaded as: `/renshi:<skill>`. */
export const SKILLS_PLUGIN = 'renshi'

const PART = '[a-z0-9]+(?:-[a-z0-9]+)*'

/** A valid skill name: lowercase letters, digits and hyphens, with one app's short name and a colon before it at most (`testing:set-up`). */
export const SKILL_NAME = new RegExp(`^(?:${PART}:)?${PART}$`)

/** A skill's own name, without an app's before it: what an app calls it, and what a new skill of the user's takes. */
export const OWN_SKILL_NAME = new RegExp(`^${PART}$`)

/** The longest name an agent takes, an app's short name and the colon included. */
export const MAX_SKILL_NAME = 64

/** The skill's folder, where a colon is not allowed (Windows): `testing-set-up`. Two skills never share one (`allSkills`). */
export const skillFolder = (name: string) => name.replace(':', '-')

/** The short name of the app a skill is called after: `testing` of `testing:set-up`. */
export const skillPrefix = (name: string): string | undefined => (name.includes(':') ? name.slice(0, name.indexOf(':')) : undefined)

/** An app's skill in `disabledSkills` and `skillValues`: its holder, then its own name, so renaming the app keeps the choices. */
export const appSkillId = (holderId: string, skill: string) => `app:${holderId}:${skill}`
export const isAppSkillId = (id: string) => /^app:.+:[^:]+$/.test(id)

/** A ChatGPT skill in `disabledSkills` and `skillValues`: ChatGPT's own id, so a rename there keeps the choices. */
export const chatgptSkillId = (id: string) => `chatgpt:${id}`
export const isChatgptSkillId = (id: string) => /^chatgpt:.+$/.test(id)

/** Built-in, an app's or ChatGPT's: read-only, never stored; a user's skill of the same name replaces it. */
export const isReadOnlySkill = (skill: AppSkill) => !!(skill.builtin || skill.app || skill.chatgpt)

/** `{{name}}` in a skill's body. Dotted names (`{{env.X}}`) are not parameters. */
const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w-]*)\s*\}\}/g

/** `{{mcp.<server>}}`: the name the agents know an app's server by. */
const SERVER = /\{\{\s*mcp\.([A-Za-z0-9][\w-]*)\s*\}\}/g

/** A name typed by the user as a valid skill name: "Log in as admin" → "log-in-as-admin". */
export function skillSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

/** The placeholder names in a skill's body, in order of first use. */
export function skillPlaceholders(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]))]
}

/** Every placeholder of the body with its saved description and default, if any. A ChatGPT skill has none: its text is ChatGPT's, given as it is. */
export function skillParameters(skill: Pick<AppSkill, 'body' | 'parameters' | 'chatgpt'>): SkillParameter[] {
  if (skill.chatgpt) return []
  return skillPlaceholders(skill.body).map((name) => skill.parameters?.find((p) => p.name === name) ?? { name })
}

export function skillAppliesTo(skill: AppSkill, project: string): boolean {
  return !skill.projects?.length || skill.projects.includes(project)
}

/** The skills the helpers read; the window's settings may lack the ChatGPT ones (none then). */
type Skills = Pick<SkillSettings, 'skills' | 'appSkills'> & Partial<Pick<SkillSettings, 'chatgptSkills'>>

/** The read-only skills, in their order: Renshi's, the ChatGPT account's, the apps'. */
const givenSkills = ({ appSkills, chatgptSkills }: Omit<Skills, 'skills'>) => [...BUILTIN_SKILLS, ...(chatgptSkills ?? []), ...appSkills]

/** The user's, Renshi's, ChatGPT's and the apps' skills that get their folder, by folder: the first to ask for one keeps it. */
function skillsByFolder(settings: Skills): Map<string, AppSkill> {
  const own = settings.skills ?? []
  const found = new Map(own.map((s) => [skillFolder(s.name), s]))
  for (const skill of givenSkills(settings)) if (!found.has(skillFolder(skill.name))) found.set(skillFolder(skill.name), skill)
  return found
}

/**
 * Every skill: the user's, then the built-in, the ChatGPT account's and the installed apps' ones no user skill of the
 * same name replaces. One whose folder is another skill's is left out (`skillClash` says whose).
 */
export function allSkills(settings: Skills): AppSkill[] {
  const kept = skillsByFolder(settings)
  return [...(settings.skills ?? []), ...givenSkills(settings).filter((s) => kept.get(skillFolder(s.name)) === s)]
}

/** The user skill with the same name as a built-in, ChatGPT's or an app's one, which replaces it. */
export const replacingSkill = (settings: Pick<SkillSettings, 'skills'>, skill: AppSkill) =>
  isReadOnlySkill(skill) ? settings.skills?.find((s) => s.name === skill.name) : undefined

/** The built-in, ChatGPT or app skill a user's one replaces (the one it is a copy of). */
export const replacedSkill = (settings: Omit<Skills, 'skills'>, skill: AppSkill): AppSkill | undefined =>
  isReadOnlySkill(skill) ? undefined : givenSkills(settings).find((s) => s.name === skill.name)

/** The other skill that has a ChatGPT or an app's skill's folder, so that this one is left out: its name is the same with a hyphen for the colon, or another's. */
export function skillClash(settings: Skills, skill: AppSkill): AppSkill | undefined {
  const holds = skillsByFolder(settings).get(skillFolder(skill.name))
  return holds && holds.id !== skill.id && replacingSkill(settings, skill)?.id !== holds.id ? holds : undefined
}

/** Why a ChatGPT or an app's skill is left out, in words; undefined when it is not. */
export function skillClashReason(settings: Skills, skill: AppSkill): string | undefined {
  const other = skillClash(settings, skill)
  if (!other) return undefined
  const whose = other.builtin ? "Renshi's own" : other.chatgpt ? "ChatGPT's" : other.app ? `${other.app.name}'s` : 'your'
  return `Left out: the agents would take it for ${whose} ${other.name}, which was there first.`
}

export const skillEnabled = (settings: Pick<SkillSettings, 'disabledSkills'>, skill: AppSkill) => !settings.disabledSkills?.includes(skill.id)

/** The skills a project's sessions get: switched on, and for every project or this one. */
export function projectSkills(settings: Skills & Pick<SkillSettings, 'disabledSkills'>, project: string): AppSkill[] {
  return allSkills(settings).filter((s) => SKILL_NAME.test(s.name) && skillEnabled(settings, s) && skillAppliesTo(s, project))
}

/** Why a user's skill cannot have this name, in words; undefined when it can. It may be a built-in's or an app's: the skill then replaces it. */
export function skillNameProblem(skills: AppSkill[], id: string, name: string): string | undefined {
  if (!SKILL_NAME.test(name)) return `"${name}" is not a valid skill name: lowercase letters, digits and hyphens, e.g. "log-in-as-admin".`
  if (name.length > MAX_SKILL_NAME) return `A skill name has at most ${MAX_SKILL_NAME} characters.`
  if (skills.some((s) => s.id !== id && s.name === name)) return `There is already a skill named "${name}".`
  // The same folder for two skills (`linear:globex-triage`, `linear-globex-triage`): an agent would see only one.
  const twin = [...skills, ...BUILTIN_SKILLS].find((s) => s.id !== id && s.name !== name && skillFolder(s.name) === skillFolder(name))
  return twin && `The agents would take "${name}" for ${twin.name}: choose another name.`
}

/** Whether a project's sessions get one of Renshi's own skills (or the user's copy of it). */
export const hasOwnSkill = (settings: Pick<StoredSkills, 'skills' | 'disabledSkills'>, project: string, name: string): boolean =>
  projectSkills({ ...settings, appSkills: [] }, project).some((s) => s.name === name)

/** `{{mcp.<server>}}` as the agents know that server of the app the skill is called after (its copies' too); kept in a skill of no app. */
export function withServerNames(text: string, name: string): string {
  const prefix = skillPrefix(name)
  return prefix ? text.replace(SERVER, (_, server: string) => appServerName(prefix, server)) : text
}

/** The body with the project's values (else the defaults) in place; placeholders without either are kept and listed. */
export function renderSkill(skill: AppSkill, project: ProjectSettings | undefined): { body: string; missing: string[] } {
  // ChatGPT's text, literal: its `{{…}}` are its own.
  if (skill.chatgpt) return { body: skill.body, missing: [] }
  const values = project?.skillValues?.[skill.id] ?? {}
  const parameters = skillParameters(skill)
  const missing: string[] = []
  const valueOf = (name: string) => {
    const value = values[name]?.trim() ? values[name] : parameters.find((p) => p.name === name)?.default
    return value?.trim() ? value : undefined
  }
  for (const { name } of parameters) if (valueOf(name) === undefined) missing.push(name)
  // A function replacer inserts values verbatim (no `$&` expansion).
  const body = withServerNames(skill.body, skill.name).replace(PLACEHOLDER, (match, name: string) => valueOf(name) ?? match)
  return { body, missing }
}

const yamlString = (text: string) => JSON.stringify(text.replace(/\s+/g, ' ').trim())

/** The SKILL.md written into a session; `name` where the agent does not take the skill's own. */
export function skillMarkdown(skill: AppSkill, project: ProjectSettings | undefined, name = skill.name): string {
  const { body, missing } = renderSkill(skill, project)
  const note = missing.length
    ? `\n\n> Not set for this project: ${missing.map((m) => `{{${m}}}`).join(', ')}. Ask the user for these values before relying on them.\n`
    : '\n'
  return `---\nname: ${name}\ndescription: ${yamlString(skill.description)}\n---\n\n${body.trim()}${note}`
}
