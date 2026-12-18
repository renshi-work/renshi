import type { AppBuild, AppSettingDef } from '../../shared'
import { OPTIONAL_MODULES } from '../../frame/runtime/modules'

/** A build as Renshi's place shows it and its frame runs it. */
export interface FrameBuildInfo {
  /** The address its frame loads it under (`app.js?build=`). */
  built: string
  name?: string
  icon?: string
  updateError?: string
  /** The settings Renshi draws for it. */
  fields?: AppSettingDef[]
  /** Why it does not run (no bundle). */
  error?: string
  /** The host modules loaded only for an app that imports them. */
  uses: string[]
  /** Its manifest asks for the session whose tab shows it. */
  session?: boolean
}

/** The latest code of each app (by `appKey`) and the address it goes under. */
const latest = new Map<string, { version: string; bundle: string; built: string }>()
let revisions = 0

/**
 * The address of an app's build for its frames: one per version of the app and per code. A frame keeps the module of an
 * address it imported, so code that changed under the same version (an app's files edited in place) gets a new one;
 * the same code keeps its address, so a spare frame that loaded it ahead runs it as is.
 */
export function frameBuildId(key: string, version: string | number, bundle: string): string {
  const known = latest.get(key)
  const at = `${key}@${version}`
  if (known?.version === String(version) && known.bundle === bundle) return known.built
  const built = known?.version === String(version) ? `${at}~${++revisions}` : at
  latest.set(key, { version: String(version), bundle, built })
  return built
}

/** What a place and its frame need of main's build. */
export function frameBuildInfo(key: string, version: string | number, made: AppBuild): FrameBuildInfo {
  if (made.error || !made.bundle) return { built: `${key}@${version}`, name: made.name, error: made.error ?? 'Empty app.', uses: [] }
  const bundle = made.bundle
  return {
    built: frameBuildId(key, version, bundle),
    name: made.name,
    icon: made.icon,
    updateError: made.updateError,
    fields: made.fields,
    ...(made.session && { session: true }),
    uses: OPTIONAL_MODULES.filter((id) => bundle.includes(`require(${JSON.stringify(id)})`))
  }
}
