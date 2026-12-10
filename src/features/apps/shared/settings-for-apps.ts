import type { EnvVar, ProjectSettings } from '../../../shared/core/projects'
import { isSecret } from '../../../shared/core/environments'

/** The part of `Settings` that holds the user's variables: every project, each project, each environment. */
export interface SettingsWithVariables {
  env: EnvVar[]
  projects: Record<string, ProjectSettings>
}

/**
 * The settings as an app reads them (`@renshi/app`'s deprecated `api.getSettings` and its `settings` event): every
 * variable's value blanked when its name is secret at any scope, so an app never reads a secret (HTTP sign-in
 * passwords are variables too). Names, descriptions and the non-secret values stay.
 */
export function settingsForApps<S extends SettingsWithVariables>(settings: S): S {
  const lists = [settings.env, ...Object.values(settings.projects).flatMap((p) => [p.env, ...(p.environments ?? []).map((e) => e.env)])]
  const secret = new Set(lists.flatMap((list) => (list ?? []).filter(isSecret).map((v) => v.key.trim())))
  const blank = (list: EnvVar[] | undefined) => list?.map((v) => (isSecret(v) || secret.has(v.key.trim()) ? { ...v, value: '' } : v))
  const projects = Object.fromEntries(
    Object.entries(settings.projects).map(([path, p]) => [
      path,
      {
        ...p,
        ...(p.env && { env: blank(p.env) }),
        ...(p.environments && { environments: p.environments.map((e) => ({ ...e, ...(e.env && { env: blank(e.env) }) })) })
      }
    ])
  )
  return { ...settings, env: blank(settings.env) ?? [], projects }
}
