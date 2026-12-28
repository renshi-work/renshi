/**
 * Settings page ids and links. The pages themselves (label, icon, group, component) and the searchable rows are the
 * registry in src/renderer/src/settings/ (pages.ts composes it); this file stays free of components so the links
 * that pages render can import it.
 */

/** The fixed pages of Settings, in the sidebar's order (each has an entry in settings/pages.ts). */
export const STATIC_SETTINGS_PAGES = [
  'general',
  'notifications',
  'appearance',
  'shortcuts',
  'voice',
  'models',
  'git',
  // Holds the Downloads rows too: the old `downloads` page id lands here (settingsPage).
  'browser',
  'agents',
  // The id predates the page's name: kept so saved links and the agent's links still land.
  'environment',
  'profiles',
  'skills',
  'tracing',
  'advanced'
] as const

export type StaticSettingsPageId = (typeof STATIC_SETTINGS_PAGES)[number]

export type SettingsPageId =
  | StaticSettingsPageId
  /** The Marketplace (Settings → Apps). */
  | 'apps'
  /** One installation of an app. */
  | `app:${string}`
  /** An app of the Marketplace that is not installed. */
  | `marketplace:${string}`
  | `project:${string}`

export const isStaticSettingsPage = (id: string): id is StaticSettingsPageId => (STATIC_SETTINGS_PAGES as readonly string[]).includes(id)

export const projectPage = (cwd: string): SettingsPageId => `project:${cwd}`
export const appPage = (installationId: string): SettingsPageId => `app:${installationId}`
export const listingPage = (appId: string): SettingsPageId => `marketplace:${appId}`
/** The target that tells an installation's page it was reached from a Marketplace card: it shows "Back to Marketplace" and opens on About. */
export const FROM_MARKETPLACE = 'from-marketplace'

/** Page ids that moved: links saved or handed out before still land. */
const MOVED_PAGES: Record<string, SettingsPageId> = { downloads: 'browser' }

/** The page an id (from a link, a command) names today; undefined when there is none. */
export function settingsPage(id: string): SettingsPageId | undefined {
  if (id.startsWith('project:') || id.startsWith('app:') || id.startsWith('marketplace:') || id === 'apps') return id as SettingsPageId
  const page = MOVED_PAGES[id] ?? id
  return isStaticSettingsPage(page) ? page : undefined
}
