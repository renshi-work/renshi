import { SDK_VERSION } from './version'

/**
 * The released surface: api/v<major>.json lists the runtime names of each module Renshi gives apps, for that major. A
 * minor may add names (to the list, host-modules.d.ts and Renshi's module, with SDK_VERSION's minor raised); only a new
 * major (a new api/v<major>.json) may drop one.
 */
export interface ApiFile {
  /** The newest SDK version the lists describe. */
  sdk: string
  /** Module ids that are another's old name (`@renshi/inbox` → `@renshi/app`). */
  aliases?: Record<string, string>
  modules: Record<string, string[]>
}

export const majorOf = (version: string) => Number(version.split('.')[0])

/** What is wrong with the names a module of Renshi has against the released list of the current major; [] when nothing. */
export function surfaceProblems(moduleId: string, names: string[], released: ApiFile, sdkVersion: string = SDK_VERSION): string[] {
  const major = majorOf(sdkVersion)
  if (majorOf(released.sdk) !== major) return [`api/v${majorOf(released.sdk)}.json is not SDK ${sdkVersion}'s list: read api/v${major}.json.`]
  const list = released.modules[moduleId]
  if (!list) return [`api/v${major}.json has no list for ${moduleId}.`]
  const have = new Set(names)
  const listed = new Set(list)
  return [
    ...list
      .filter((name) => !have.has(name))
      .map((name) => `${moduleId} lost "${name}", released in SDK ${major}: removing it needs SDK ${major + 1}.0.0 and api/v${major + 1}.json.`),
    ...names
      .filter((name) => !listed.has(name))
      .map((name) => `${moduleId} has "${name}", not in api/v${major}.json: add it there and to host-modules.d.ts, and raise SDK_VERSION's minor.`)
  ]
}
