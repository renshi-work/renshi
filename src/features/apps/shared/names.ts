import type { AppInstallation } from './types'

/**
 * An installation's short name (`AppInstallation.slug`): what its servers (`release_desk_testrail`) and skills
 * (`release-desk:triage`) are called after. Fixed at install, so the Install dialog refuses a name whose short form is taken.
 */

/** Servers were named after the installation's name, cut here, before short names were kept: the length stays. */
const MAX = 40

/** Exactly what servers were named before short names were kept, with dashes. */
const dashed = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX) || 'app'

/** The short name a name gives a new installation. */
export const slugOfName = (name: string): string => dashed(name).replace(/-+$/, '')

/** An installation's short name: fixed at install, or (not read through the settings' load) made from its name. */
export const installationSlug = (installation: Pick<AppInstallation, 'name' | 'slug'>): string => installation.slug ?? dashed(installation.name)

const hasTools = (a: AppInstallation): boolean => !!(a.connector ?? a.connectors)

/**
 * The installations of a settings file, each with a short name: one installed before they were kept gets what its
 * connector is called today, so no call in a message or a skill changes. Two of the same name: the one with a connector
 * first (the other had no name of its own for an agent), the next ones `-2`, `-3` as their servers were.
 */
export function withSlugs(apps: AppInstallation[]): AppInstallation[] {
  if (apps.every((a) => a.slug)) return apps
  const taken = new Set(apps.flatMap((a) => a.slug ?? []))
  const given = new Map<string, string>()
  const without = apps.filter((a) => !a.slug)
  for (const found of [...without.filter(hasTools), ...without.filter((a) => !hasTools(a))]) {
    const base = dashed(found.name)
    let slug = base
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
    taken.add(slug)
    given.set(found.id, slug)
  }
  return apps.map((a) => (a.slug ? a : { ...a, slug: given.get(a.id) }))
}

type Named = Pick<AppInstallation, 'app' | 'name' | 'slug'>

/**
 * Why an app cannot be installed under a name, in the dialog's words as it is typed; undefined when it can: its short
 * form is another installation's. Main also refuses one that would mix up its skills with others' (`installNameProblem`).
 */
export function nameProblem(name: string, installed: readonly Named[]): string | undefined {
  if (!name.trim()) return undefined
  const slug = slugOfName(name)
  const taken = installed.find((a) => installationSlug(a) === slug)
  return taken && `${taken.name} is already installed. Choose another name.`
}

/** The name the Install dialog starts with: the app's, or "Linear 2" when it is installed already (the first one free). */
export function freeName(name: string, appId: string, installed: readonly Named[]): string {
  // Another app's installation of that name is the dialog's to say: the user may not expect it.
  return installed.some((a) => a.app === appId) ? numberedAppName(name, (next) => !nameProblem(next, installed), installed.length) : name
}

/** "Linear 2", or the first number after it that `free` takes. Past a length the number no longer shows in the short form: the dialog then asks for another name. */
export function numberedAppName(name: string, free: (name: string) => boolean, installed: number): string {
  for (let n = 2; ; n++) {
    const next = `${name} ${n}`
    if (free(next) || n > installed + 2) return next
  }
}
