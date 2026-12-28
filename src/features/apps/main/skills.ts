import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_SKILL_NAME, OWN_SKILL_NAME, appSkillId, replacingSkill, skillClash, skillClashReason, type AppSkill } from '../../skills/shared'
import { parseFrontMatter } from '../../skills/main'
import { installationSlug, nameProblem, previewHolderId, previewInstallation, slugOfName, type AppInstallation, type AppSource, type SourceSkills } from '../shared'
import { errorMessage } from '../../../shared/core/errors'
import { iconData, readManifest } from './build/compile'
import { applySettingsAction, appsHost, getSettings } from './host'
import { appFolder, appInProject, installation } from './keys/holders'
import { appDir } from './sharing/folders'

/**
 * The skills an app brings: `skills/<name>/SKILL.md` in its folder, with text files beside it. Read as text each time
 * they are asked for, nothing of the app running; the agents get them as the installation's (`testing:set-up`).
 */

const SKILLS = 'skills'
const SKILL_FILE = 'SKILL.md'
const MAX_DESCRIPTION = 1024
const MAX_FILE = 256 * 1024
/** Of one app's skills together: they are read at each message. */
const MAX_FILES = 200
const MAX_TOTAL = 2 * 1024 * 1024

/** A skill as its app's folder has it. */
export type AppSkillFiles = Required<Pick<AppSkill, 'name' | 'description' | 'body' | 'files'>>

/** A file's text; throws, in words, for one that is not. */
function readTextFile(path: string, shown: string): string {
  const bytes = readFileSync(path)
  if (bytes.length > MAX_FILE) throw new Error(`${shown} is larger than ${MAX_FILE / 1024} KB.`)
  try {
    if (bytes.includes(0)) throw new Error('binary')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error(`${shown} is not a text file: a skill holds text only.`)
  }
}

/** The files of a skill's folder by path, SKILL.md included. A link is refused, wherever it leads: it could read any file of this computer, and is not published. */
function skillFiles(dir: string, shown: string, left: { files: number; bytes: number }): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (prefix: string) => {
    for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // What the system leaves (.DS_Store), and what is never published.
      if (entry.name.startsWith('.')) continue
      const path = `${prefix}${entry.name}`
      if (entry.isSymbolicLink()) throw new Error(`${shown}/${path} is a link: put the file itself there.`)
      if (entry.isDirectory()) walk(`${path}/`)
      else if (entry.isFile()) {
        files[path] = readTextFile(join(dir, path), `${shown}/${path}`)
        left.files--
        left.bytes -= Buffer.byteLength(files[path])
        if (left.files < 0) throw new Error(`The app's skills have more than ${MAX_FILES} files.`)
        if (left.bytes < 0) throw new Error(`The app's skills are larger than ${MAX_TOTAL / 1024 / 1024} MB together.`)
      }
    }
  }
  walk('')
  return files
}

function readSkill(dir: string, name: string, left: { files: number; bytes: number }): AppSkillFiles {
  const shown = `${SKILLS}/${name}`
  if (!OWN_SKILL_NAME.test(name)) throw new Error(`${shown}: a skill's folder is its name, in lowercase letters, digits and hyphens ("set-up").`)
  const { [SKILL_FILE]: text, ...files } = skillFiles(dir, shown, left)
  if (text === undefined) throw new Error(`${shown} has no ${SKILL_FILE}.`)
  const { data, body } = parseFrontMatter(text)
  if (data.name !== name) throw new Error(`${shown}/${SKILL_FILE} starts with "---", "name: ${name}" (its folder's name: Renshi adds the app's), its description and "---".`)
  const description = data.description?.trim()
  if (!description) throw new Error(`${shown}/${SKILL_FILE} has no "description": what the skill does and when to use it, the agent decides from it alone.`)
  if (description.length > MAX_DESCRIPTION) throw new Error(`The description of ${shown}/${SKILL_FILE} is longer than ${MAX_DESCRIPTION} characters.`)
  if (!body.trim()) throw new Error(`${shown}/${SKILL_FILE} has no instructions.`)
  return { name, description, body: body.trim(), files }
}

/** The skills in an app's folder, and what is wrong with those left out, one line each. */
export function readAppSkills(dir: string): { skills: AppSkillFiles[]; problems: string[] } {
  const root = join(dir, SKILLS)
  const skills: AppSkillFiles[] = []
  const problems: string[] = []
  const stat = lstatSync(root, { throwIfNoEntry: false })
  if (!stat) return { skills, problems }
  if (!stat.isDirectory()) return { skills, problems: [`${SKILLS} is not a folder of the app.`] }
  const left = { files: MAX_FILES, bytes: MAX_TOTAL }
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.name.startsWith('.')) continue
    try {
      if (!entry.isDirectory()) throw new Error(`${SKILLS}/${entry.name} is not a skill's folder: a skill is ${SKILLS}/<name>/${SKILL_FILE}.`)
      skills.push(readSkill(join(root, entry.name), entry.name, left))
    } catch (err) {
      problems.push(errorMessage(err))
    }
  }
  return { skills, problems }
}

/** Never throws: an app whose files are gone brings none. */
function skillsIn(dir: () => string): { skills: AppSkillFiles[]; problems: string[] } {
  try {
    return readAppSkills(dir())
  } catch (err) {
    return { skills: [], problems: [errorMessage(err)] }
  }
}

const asAppSkill = (holder: { id: string; name: string; slug: string; icon?: string }, { files, ...skill }: AppSkillFiles): AppSkill => ({
  ...skill,
  id: appSkillId(holder.id, skill.name),
  name: `${holder.slug}:${skill.name}`,
  app: { id: holder.id, name: holder.name, ...(holder.icon && { icon: holder.icon }) },
  ...(Object.keys(files).length && { files })
})

const tooLong = (slug: string, skill: AppSkillFiles): string | undefined =>
  slug.length + 1 + skill.name.length > MAX_SKILL_NAME ? `${slug}:${skill.name} is longer than ${MAX_SKILL_NAME} characters: give the skill a shorter name.` : undefined

// ---- whose skills, and what is in their way --------------------------------------------------------

/** An app's folder that gives its skills, as whom. */
interface Giver {
  id: string
  name: string
  slug: string
  dir: () => string
  installation?: AppInstallation
  /** Its files are a preview's. */
  preview?: true
}

/** When something last changed among an app's own files or its skills; 0 when it is gone. */
function skillsChangedAt(dir: string): number {
  let latest = lstatSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? 0
  const walk = (path: string) => {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return
    latest = Math.max(latest, stat.mtimeMs)
    if (stat.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name))
  }
  walk(join(dir, SKILLS))
  return latest
}

const installedGiver = (found: AppInstallation): Giver => ({ id: found.id, name: found.name, slug: installationSlug(found), dir: () => appDir(found.app), installation: found })

/** A preview gives its skills under its installation's name and id, else as the app it will be. */
function previewGiver(sessionId: string, artifactId: string): Giver | undefined {
  const source = { kind: 'artifact' as const, sessionId, artifactId }
  try {
    const dir = appFolder(source)
    const found = previewInstallation(getSettings(), source)
    if (found) return { ...installedGiver(found), dir: () => dir, preview: true }
    const { name } = readManifest(dir)
    return { id: previewHolderId(sessionId, artifactId), name, slug: slugOfName(name), dir: () => dir, preview: true }
  } catch {
    // A folder that holds no app, or not yet.
    return undefined
  }
}

/** Whose skills a session's chats get (no session: the installed apps alone). One being built stands for its installation once it changed since that was installed or updated. */
function givers(sessionId?: string, project?: string): Giver[] {
  const previews = (sessionId ? appsHost().folderArtifacts(sessionId) : []).flatMap((artifactId) => previewGiver(sessionId!, artifactId) ?? [])
  const building = (found: AppInstallation) => previews.find((p) => p.installation?.id === found.id && skillsChangedAt(p.dir()) > (found.updatedAt ?? found.createdAt))
  const installed = getSettings().apps.filter((found) => project === undefined || appInProject(found, project))
  return [...installed.map((found) => building(found) ?? installedGiver(found)), ...previews.filter((p) => !p.installation)]
}

/** The projects each installation's tools and skills are in, by its id, among the projects there are (an app's skill's Projects tab). */
export function appProjects(): Record<string, string[]> {
  const projects = appsHost()
    .projects()
    .map((p) => p.path)
  return Object.fromEntries(getSettings().apps.map((found) => [found.id, projects.filter((project) => appInProject(found, project))]))
}

const withIcon = (giver: Giver) => {
  try {
    const dir = giver.dir()
    return { ...giver, icon: iconData(dir, readManifest(dir).icon) }
  } catch {
    return giver
  }
}

/**
 * The skills the apps bring: the installed ones', and those of the apps being built in the session (its own chats
 * only). `project`: the session's, as an app that only lives in sessions gives them where it has a view. In the order they came (`AppInstallation.skillsSince`), so that of two with one folder the first keeps it.
 */
export function appSkills(sessionId?: string, { icons = false, project }: { icons?: boolean; project?: string } = {}): AppSkill[] {
  return givers(sessionId, project)
    .flatMap((giver) => {
      const { skills } = skillsIn(giver.dir)
      const holder = icons && skills.length ? withIcon(giver) : giver
      return skills.filter((skill) => !tooLong(giver.slug, skill)).map((skill) => ({ skill: asAppSkill(holder, skill), since: giver.installation?.skillsSince?.[skill.name] ?? Infinity, at: giver.installation?.createdAt ?? Infinity }))
    })
    .sort((a, b) => (a.since === b.since ? (a.at === b.at ? 0 : a.at - b.at) : a.since - b.since))
    .map(({ skill }) => skill)
}

/** Whether apps being built give the session skills of their own: what its agents read is then its own, not shared with the folder's other sessions. */
export const hasPreviewSkills = (sessionId: string): boolean => givers(sessionId).some((giver) => giver.preview && existsSync(join(giver.dir(), SKILLS)))

/** An app's skills for its Skills tab, each with why the agents do not get it, and what is wrong in its files. */
export function sourceSkills(source: AppSource): SourceSkills {
  const giver = source.kind === 'artifact' ? previewGiver(source.sessionId, source.artifactId) : installation(source.installationId) && installedGiver(installation(source.installationId)!)
  if (!giver) return { skills: [], problems: [] }
  const { skills, problems } = skillsIn(giver.dir)
  const holder = skills.length ? withIcon(giver) : giver
  const own = skills.map((skill) => asAppSkill(holder, skill))
  const there = appSkills(source.kind === 'artifact' ? source.sessionId : undefined)
  const settings = { ...appsHost().skills(), appSkills: there }
  return {
    skills: own.map((skill, i) => {
      const left = tooLong(giver.slug, skills[i]!) ?? skillClashReason(settings, skill)
      return left ? { ...skill, left } : skill
    }),
    problems
  }
}

/**
 * Why an installation of the app in `dir` cannot have this name, in words; undefined when it can. Its servers and skills
 * are called after its short name (`slugOfName`): taken by another, or giving a skill the folder of one there is.
 */
export function installNameProblem(name: string, dir: string): string | undefined {
  const taken = nameProblem(name, getSettings().apps)
  if (taken) return taken
  const slug = slugOfName(name)
  const { skills } = skillsIn(() => dir)
  const long = skills.find((skill) => tooLong(slug, skill))
  if (long) return `This name is too long for its skill ${long.name}: choose a shorter one.`
  const brought = skills.map((skill) => asAppSkill({ id: 'new', name, slug }, skill))
  const settings = { ...appsHost().skills(), appSkills: [...appSkills(), ...brought] }
  for (const skill of brought) {
    const other = skillClash(settings, skill)
    if (other) return `With this name, the agents would take its skill ${skill.name} for ${other.app ? `${other.app.name}’s` : other.builtin ? 'Renshi’s' : 'your'} ${other.name}: choose another name.`
  }
  return undefined
}

/**
 * Notes when each installation's skills first came, once an app was installed or updated and at launch (an included app
 * changes with Renshi): an update never takes the folder of a skill that was there.
 */
export function noteAppSkills() {
  for (const { id } of getSettings().apps) {
    const found = installation(id)
    if (!found) continue
    const names = skillsIn(() => appDir(found.app)).skills.map((s) => s.name)
    const before = found.skillsSince ?? {}
    if (names.length === Object.keys(before).length && names.every((name) => name in before)) continue
    const now = Date.now()
    const { skillsSince: _before, ...rest } = found
    applySettingsAction({ type: 'app.save', installation: { ...rest, ...(names.length && { skillsSince: Object.fromEntries(names.map((name) => [name, before[name] ?? now])) }) } })
  }
}

/** check_app's lines on the skills of an app being built: what is wrong, then the ones its session's chats get. */
export function skillLines(source: Extract<AppSource, { kind: 'artifact' }>): string[] {
  const { skills, problems } = sourceSkills(source)
  const given = skills.filter((s) => !s.left)
  const replaced = given.filter((s) => replacingSkill(appsHost().skills(), s))
  return [
    ...(problems.length ? [`Skills to fix (Install and Publish refuse the app until then):\n${problems.map((p) => `- ${p}`).join('\n')}`] : []),
    ...skills.filter((s) => s.left).map((s) => `The skill ${s.name}: ${s.left}`),
    ...(given.length ? [`Skills: ${given.map((s) => s.name).join(', ')}. This session's chats have them from the next message on, every session once the app is installed.`] : []),
    ...replaced.map((s) => `The user has their own copy of ${s.name}, which the agents get instead.`)
  ]
}
