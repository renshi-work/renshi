import { runningServers, sessionsOnly, USER_PUBLISHER, type AppListing, type AppManifest } from '../../shared'

/**
 * The three facts shown before an app is taken (the card, About, Install, Make my own copy): where it comes from,
 * who publishes it and its license. Words only: `AppFacts.tsx` shows them.
 */

export type AppSourceFact =
  | { kind: 'included' | 'own'; text: string }
  | { kind: 'repository'; text: string; repository?: AppListing['repository'] }

/** The user's own app, never shared (once shared it is its repository's). */
export const isOwnUnshared = (app: Pick<AppListing, 'id'>) => app.id.startsWith(`${USER_PUBLISHER}/`)

/** "Included with Renshi", "Yours, not shared", the repository's name, or "Git repository" when it is no longer followed. */
export function appSource(app: Pick<AppListing, 'id' | 'included' | 'repository'>): AppSourceFact {
  if (app.included) return { kind: 'included', text: 'Included with Renshi' }
  if (isOwnUnshared(app)) return { kind: 'own', text: 'Yours, not shared' }
  if (app.repository) return { kind: 'repository', text: app.repository.name, repository: app.repository }
  return { kind: 'repository', text: 'Git repository' }
}

/** "Neocap SRL", "Mara Keller", "You" for the user's own app; undefined when nobody is named. */
export function appPublisher(app: Pick<AppListing, 'id' | 'author'>): string | undefined {
  if (isOwnUnshared(app)) return 'You'
  return app.author?.trim() || undefined
}

/** package.json's license as written, "LICENSE file" when it points to one (or only the file says), else "No license". */
export function appLicense(app: Pick<AppListing, 'manifest' | 'licenseFile'>): string {
  const license = app.manifest.license
  if (license && /^see licen[cs]e in\b/i.test(license)) return 'LICENSE file'
  if (license) return license
  return app.licenseFile ? 'LICENSE file' : 'No license'
}

/** The card's last line, its parts joined with " · ". */
export function appFactLine(app: Pick<AppListing, 'id' | 'included' | 'repository' | 'author' | 'manifest' | 'licenseFile'>): string[] {
  if (isOwnUnshared(app)) return ['You · not shared', appLicense(app)]
  return [appPublisher(app) ?? 'Unknown publisher', appSource(app).text, appLicense(app)]
}

/**
 * What Install shows the facts of: the app's listing, or for the user's own app not listed yet (the Install of a
 * folder artifact, just copied) one made from its manifest. Nothing for any other app Renshi does not list.
 */
export function installListing(appId: string, apps: AppListing[], manifest: AppManifest | null): AppListing | undefined {
  const listed = apps.find((a) => a.id === appId)
  if (listed) return listed
  if (!manifest || !isOwnUnshared({ id: appId })) return undefined
  return { id: appId, manifest, included: false, owner: true, history: [] }
}

/** A list in words: "a", "a and b", "a, b and c". */
const inWords = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/**
 * What Uninstall says goes and what stays: "Its tab, its tools and its skills go with it. What it saved is kept." An app
 * in sessions only has tabs, any other views; tools and skills when it brings them; a `single` app keeps its data for its
 * next installation, any other loses it with its keys.
 */
export function uninstallLine(
  manifest: Pick<AppManifest, 'places' | 'repository' | 'mcp' | 'single'> | undefined,
  { views, skills, others }: { views: number; skills: number; others: boolean }
): string {
  const where = sessionsOnly(manifest) ? (views > 1 ? 'its tabs' : 'its tab') : 'its views'
  const keeps = !!manifest?.single
  const goes = [
    where,
    ...(runningServers(manifest).length ? ['its tools'] : []),
    ...(skills ? [skills > 1 ? 'its skills' : 'its skill'] : []),
    ...(keeps ? [] : ['its data', 'its keys'])
  ]
  const line = inWords(goes)
  return [`${line.charAt(0).toUpperCase()}${line.slice(1)} go with it.`, keeps && 'What it saved is kept.', others && 'The other installations of the app stay.'].filter(Boolean).join(' ')
}
