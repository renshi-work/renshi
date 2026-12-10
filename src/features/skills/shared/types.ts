/**
 * The skills feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ProjectSettings } from '../../../shared/core/projects'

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
  /** Lowercase letters, digits and hyphens: the SKILL.md name and folder. */
  name: string
  /** When to use it. The agent decides from this alone whether to load the skill. */
  description: string
  /** Markdown instructions. `{{param}}` placeholders are replaced with the project's values. */
  body: string
  /** Project folders it applies to. Empty or missing: every project. */
  projects?: string[]
  /** Descriptions and defaults of the body's placeholders, by name. Placeholders without an entry still work. */
  parameters?: SkillParameter[]
  /** Shipped with the app (read-only; a user skill with the same name replaces it). */
  builtin?: boolean
  /** Built-in skills only: files written next to SKILL.md (path relative to the skill's folder → text), e.g. references. */
  files?: Record<string, string>
}

/** The part of Settings the skills read and change (`Settings.skills`, `disabledSkills`, each project's `skillValues`). */
export interface SkillSettings {
  /** The user's skills (the built-in ones are BUILTIN_SKILLS, never stored). */
  skills: AppSkill[]
  /** Skills switched off, by id (built-in ones too). */
  disabledSkills: string[]
  projects: Record<string, ProjectSettings>
}

/** The skills' settings actions (part of `SettingsAction`, applied by `applySettingsAction`; rules in main/settings.ts). */
export type SkillAction =
  | { type: 'skill.save'; skill: AppSkill }
  | { type: 'skill.delete'; id: string }
  | { type: 'skill.enable'; id: string; enabled: boolean }
  | { type: 'skill.values'; id: string; project: string; values: Record<string, string> }
