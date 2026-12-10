import type { EnvVar, ProjectEnvironment, ProjectSettings } from './projects'

/** Id of the environment every project starts with. */
export const DEFAULT_ENVIRONMENT_ID = 'default'

/**
 * The project's environments. A project that never saved any has one "Default"
 * environment, built from the App URL and base branch it had before environments existed.
 */
export function projectEnvironments(project: ProjectSettings | undefined): ProjectEnvironment[] {
  if (project?.environments?.length) return project.environments
  return [
    {
      id: DEFAULT_ENVIRONMENT_ID,
      name: 'Default',
      branch: project?.baseBranch?.trim() || undefined,
      url: project?.startUrl?.trim() || undefined
    }
  ]
}

/** The environment new sessions start in. */
export function defaultEnvironment(project: ProjectSettings | undefined): ProjectEnvironment {
  const environments = projectEnvironments(project)
  return environments.find((e) => e.id === project?.defaultEnvironment) ?? environments[0]
}

export function findEnvironment(project: ProjectSettings | undefined, id: string | undefined): ProjectEnvironment | undefined {
  return id ? projectEnvironments(project).find((e) => e.id === id) : undefined
}

/** Variables are secret unless the user said otherwise (values set before the flag existed stay hidden). */
export const isSecret = (v: Pick<EnvVar, 'secret'>) => v.secret !== false

/**
 * Like mergeEnvVars, keeping each variable's description, secrecy and source. An override
 * without a description keeps the one it replaces; a name secret anywhere stays secret; an empty
 * value (a declaration) does not replace a value.
 */
export function mergeEnvVarList<S extends string>(
  ...lists: [S, EnvVar[] | undefined][]
): (EnvVar & { key: string; source: S })[] {
  const merged = new Map<string, EnvVar & { source: S }>()
  for (const [source, list] of lists) {
    for (const v of list ?? []) {
      const key = v.key.trim()
      if (!key) continue
      const previous = merged.get(key)
      // An empty value only declares the variable: it does not hide a value set at a wider scope.
      if (previous && !v.value && previous.value) {
        merged.set(key, { ...previous, description: previous.description || v.description?.trim(), secret: isSecret(previous) || isSecret(v) })
        continue
      }
      const description = v.description?.trim() || previous?.description
      // Secret at any scope: secret everywhere.
      const secret = previous && isSecret(previous) ? true : v.secret
      merged.set(key, { ...v, key, description, secret, source })
    }
  }
  return [...merged.values()]
}

/** Applies variable lists in order, later ones overriding earlier ones. Rows without a name are skipped. */
export function mergeEnvVars(...lists: (EnvVar[] | undefined)[]): Record<string, string> {
  const env: Record<string, string> = {}
  for (const list of lists) {
    for (const { key, value } of list ?? []) {
      const name = key.trim()
      // An empty value only declares the variable: it does not hide a value set at a wider scope.
      if (name && (value || !env[name])) env[name] = value
    }
  }
  return env
}
