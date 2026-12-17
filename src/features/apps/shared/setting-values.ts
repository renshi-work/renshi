import { previewHolderId, previewInstallation, type AppManifest, type AppSettingChoice, type AppSettingDef, type AppSource } from './apps'
import type { AppsSettingsPart } from './types'
import { appFields } from './writing'

/**
 * The settings Renshi draws for an app (manifest `settings` as a list, `AppManifest.fields`): what is kept for an
 * installation, or a preview's own, and how it is read. Main holds every change to these rules (`settingProblem`).
 */

/** A switch's, or a text's or choice's. */
export type AppSettingValue = string | boolean

/** What the user (or the agent) chose, by field id: for the app, and per project (its path) where the field says so. A field not in it is unset. */
export interface AppSettingValues {
  app?: Record<string, AppSettingValue>
  projects?: Record<string, Record<string, AppSettingValue>>
}

/** The longest value kept: a path, a branch, a sentence. */
export const MAX_SETTING_LENGTH = 2000
/** What `settingChoices` of a server.ts may answer at most. */
export const MAX_SETTING_CHOICES = 200

const own = <T>(of: Record<string, T> | undefined, key: string): T | undefined => (of && Object.hasOwn(of, key) ? of[key] : undefined)

/**
 * A field's value as the app reads it: undefined while nothing is set (a switch: false), for a field the app does not
 * declare, for one kept per project without a project, and for a choice its manifest no longer lists.
 */
export function settingValue(field: AppSettingDef | undefined, values: AppSettingValues | undefined, project: string | undefined): AppSettingValue | undefined {
  if (!field) return undefined
  const kept = field.per === 'project' ? (project === undefined ? undefined : own(own(values?.projects, project), field.id)) : own(values?.app, field.id)
  if (field.type === 'switch') return kept === true
  if (typeof kept !== 'string' || !kept) return undefined
  return field.type === 'choice' && Array.isArray(field.choices) && !field.choices.some((c) => c.value === kept) ? undefined : kept
}

/** Every field's value for a project, by id: what a page gets. */
export function settingsFor(fields: readonly AppSettingDef[] | undefined, values: AppSettingValues | undefined, project: string | undefined): Record<string, AppSettingValue> {
  return Object.fromEntries(
    (fields ?? []).flatMap((field) => {
      const value = settingValue(field, values, project)
      return value === undefined ? [] : [[field.id, value]]
    })
  )
}

/** Why a value cannot be a field's, undefined when it can (null: unset it). `server.ts`'s choices are checked where they are known. */
export function settingProblem(manifest: Pick<AppManifest, 'name' | 'fields' | 'write'> | undefined, id: string, project: string | undefined, value: unknown): string | undefined {
  // Renshi's own for the app (`renshi.writingAgent`) too.
  const field = appFields(manifest).find((f) => f.id === id)
  if (!field) return `${manifest?.name ?? 'This app'} has no setting "${id}".`
  if (field.per === 'project' && !project) return `"${field.label}" is set for a project.`
  if (field.per !== 'project' && project) return `"${field.label}" is set for every project at once.`
  if (value === null) return undefined
  if (field.type === 'switch') return typeof value === 'boolean' ? undefined : `"${field.label}" is on or off.`
  if (typeof value !== 'string') return `"${field.label}" takes a text.`
  if (value.length > MAX_SETTING_LENGTH) return `"${field.label}" is too long.`
  if (field.type === 'choice' && Array.isArray(field.choices) && value && !field.choices.some((c) => c.value === value)) return `"${value}" is not a choice of "${field.label}".`
  return undefined
}

/** The values with one changed; null, an empty text or a switch turned off takes it out. */
export function withSetting(values: AppSettingValues | undefined, id: string, project: string | undefined, value: AppSettingValue | null): AppSettingValues {
  const trimmed = typeof value === 'string' ? value.trim() : value
  const change = (of: Record<string, AppSettingValue> | undefined) => {
    const { [id]: _before, ...rest } = of ?? {}
    return trimmed === null || trimmed === '' || trimmed === false ? rest : { ...rest, [id]: trimmed }
  }
  if (project === undefined) return { ...values, app: change(values?.app) }
  const { [project]: before, ...others } = values?.projects ?? {}
  const next = change(before)
  return { ...values, projects: Object.keys(next).length ? { ...others, [project]: next } : others }
}

/**
 * Whose values an app reads: an installation's; a preview's own, which start as those of the installation it runs as
 * (trying another one in a preview changes nothing installed).
 */
export function settingValues(settings: Pick<AppsSettingsPart, 'apps' | 'appPreviews'>, source: AppSource): AppSettingValues | undefined {
  if (source.kind === 'installation') return settings.apps.find((a) => a.id === source.installationId)?.settings
  return settings.appPreviews?.[previewHolderId(source.sessionId, source.artifactId)]?.settings ?? previewInstallation(settings, source)?.settings
}

/** What a server.ts's `settingChoices` answered, as choices: a text is a value, anything else is left out. */
export function choicesOf(answer: unknown): AppSettingChoice[] {
  if (!Array.isArray(answer)) throw new Error('settingChoices of server.ts must return a list.')
  const seen = new Set<string>()
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_SETTING_LENGTH) : undefined)
  return answer.slice(0, MAX_SETTING_CHOICES).flatMap((one: unknown) => {
    const given = typeof one === 'string' ? { value: one } : one && typeof one === 'object' ? (one as Record<string, unknown>) : {}
    const value = text(given.value)
    if (!value || seen.has(value)) return []
    seen.add(value)
    const label = text(given.label)
    const hint = text(given.hint)
    return [{ value, ...(label && { label }), ...(hint && { hint }) }]
  })
}
