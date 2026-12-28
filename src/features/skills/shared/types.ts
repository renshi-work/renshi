/**
 * The skills feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ProjectSettings } from '../../../shared/core/projects'
import type { ProjectScope } from '../../../shared/core/project-scope'

/** A `{{name}}` placeholder in a skill's body, filled per project (see ProjectSettings.skillValues). */
export interface SkillParameter {
  name: string
  /** Shown next to the value field in project settings. */
  description?: string
  /** Used when a project leaves the value empty. */
  default?: string
}

/**
 * A skill managed in the app (Settings → Skills). Written as `skills/<name>/SKILL.md` of the `renshi`
 * plugin of each matching session's folder (in Renshi's data): Claude loads it as a plugin skill (`/renshi:<name>`),
 * Codex gets it listed in its instructions. Only the description is in context until used.
 */
export interface AppSkill {
  id: string
  /**
   * Lowercase letters, digits and hyphens; an app's (or the user's copy of it) has the app's short name and a colon before
   * it: `testing:set-up`. Its folder has a hyphen there (`skillFolder`).
   */
  name: string
  /** When to use it. The agent decides from this alone whether to load the skill. */
  description: string
  /** Markdown instructions. `{{param}}` placeholders are replaced with the project's values. */
  body: string
  /** Descriptions and defaults of the body's placeholders, by name. Placeholders without an entry still work. */
  parameters?: SkillParameter[]
  /** Shipped with the app (read-only; a user skill with the same name replaces it). */
  builtin?: boolean
  /** The app it comes with (read-only; a user skill with the same name replaces it). */
  app?: SkillApp
  /** Text files written next to SKILL.md (path relative to the skill's folder → text), e.g. references: a built-in's, an app's, or those a copy of one took along. */
  files?: Record<string, string>
}

/** The app a skill comes with. */
export interface SkillApp {
  /** Its holder: the installation's id, or the preview's for an app being built in a session. */
  id: string
  /** The installation's name: "Testing". */
  name: string
  /** The app's logo as a data URL, for the window only. */
  icon?: string
}

/** The part of Settings the skills read and change (`Settings.skills`, `disabledSkills`, `skillProjects`, each project's `skillValues`). */
export interface StoredSkills {
  /** The user's skills (the built-in ones are BUILTIN_SKILLS, never stored). */
  skills: AppSkill[]
  /** Skills switched off, by id (built-in ones, and apps' as `app:<installation id>:<skill>`). */
  disabledSkills: string[]
  /** The projects of each skill (built-in and apps' included), by id; no entry: every project. */
  skillProjects?: Record<string, ProjectScope>
  projects: Record<string, ProjectSettings>
}

/** The skills there are: the saved part, with what the installed apps bring (never stored: read from their folders). */
export interface SkillSettings extends StoredSkills {
  /** The apps' skills, the ones there first before the others: of two that want one folder, the first keeps it. */
  appSkills: AppSkill[]
}

/** The skills' settings actions (part of `SettingsAction`, applied by `applySettingsAction`; rules in main/settings.ts). */
export type SkillAction =
  /** `projects`: a new skill's (a copy takes the original's), or the agent's `this` / `all` on an existing one (All keeps the last selection). */
  | { type: 'skill.save'; skill: AppSkill; projects?: ProjectScope }
  /** All projects on or off (the last selection comes back). */
  | { type: 'skill.scope'; id: string; all: boolean }
  /** One project's switch, on a skill's page or a project's. */
  | { type: 'skill.project'; id: string; project: string; on: boolean }
  | { type: 'skill.delete'; id: string }
  | { type: 'skill.enable'; id: string; enabled: boolean }
  | { type: 'skill.values'; id: string; project: string; values: Record<string, string> }
