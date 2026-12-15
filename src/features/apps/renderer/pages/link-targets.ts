import { matchAppLink, type AppInstallation, type AppListing, type AppManifest, type PlainValues } from '../../shared'

/**
 * Which installations open a link of the chat, the one a plain click takes first. Pure: the installations, what their
 * manifests declare and which connector the agent used come in (`use-app-links.tsx` reads them).
 */

/** What links need of an installation whose app declares pages. */
export interface LinkInstallation {
  id: string
  appId: string
  app: string
  /** What its name adds to the app's ("Linear · Acme": "Acme"); undefined when it adds nothing. */
  label?: string
  icon?: string
  pages: AppManifest['pages']
  values: PlainValues
}

export interface LinkTarget {
  installation: LinkInstallation
  /** The item's path in the app. */
  path: string
  /** The installation's name, when several installations of the app open the link. */
  label?: string
}

/** An item an installation's connector named in an answer, by its address. */
export interface UsedLink {
  installationId: string
  link: string
}

/** The installation whose connector named an item last, by `itemKey`: only where that changes which one comes first. */
export type LastUsed = Record<string, string>

/** How many of the connectors' items are remembered, the oldest forgotten first. */
export const MAX_USED_LINKS = 500

/** The installation's name without the app's it starts with. */
function labelOf(name: string, app: string): string | undefined {
  if (name === app) return undefined
  return (name.startsWith(app) && /^[\s·:–—-]+(\S.*)$/.exec(name.slice(app.length))?.[1]) || name
}

/** The installations whose app declares pages, in settings order. */
export function linkInstallations(installations: AppInstallation[], apps: AppListing[] | null): LinkInstallation[] {
  return installations.flatMap((installation) => {
    const listing = apps?.find((a) => a.id === installation.app)
    const { name, pages } = listing?.manifest ?? {}
    if (!listing || !name || !pages?.length) return []
    return [{ id: installation.id, appId: listing.id, app: name, label: labelOf(installation.name, name), icon: listing.icon, pages, values: installation.keyValues }]
  })
}

const matches = (installations: LinkInstallation[], href: string): LinkTarget[] =>
  installations.flatMap((installation) => {
    const path = matchAppLink(installation.pages, href, installation.values)?.path
    return path === undefined ? [] : [{ installation, path }]
  })

/** The item a link is at, whatever the rest of its address says: where each installation that knows it shows it. */
const itemKey = (targets: LinkTarget[]) => targets.map((t) => `${t.installation.id} ${t.path}`).join('\n')

/** Remembers the items a connector's answer named; the same list when it named none. */
export function rememberUsed(used: UsedLink[], installationId: string, links: string[]): UsedLink[] {
  if (!links.length) return used
  const named = new Set(links)
  const others = used.filter((u) => u.installationId !== installationId || !named.has(u.link))
  return [...others, ...[...named].map((link) => ({ installationId, link }))].slice(-MAX_USED_LINKS)
}

/**
 * Which installation was used last for each item several know. Sorted, and without those settings order already puts
 * first, so the same answers are the same JSON however many calls were made.
 */
export function lastUsedByItem(installations: LinkInstallation[], used: UsedLink[]): LastUsed {
  if (installations.length < 2) return {}
  const last = new Map<string, { id: string; first: string }>()
  for (const { installationId, link } of used) {
    const targets = matches(installations, link)
    if (targets.length < 2 || !targets.some((t) => t.installation.id === installationId)) continue
    last.set(itemKey(targets), { id: installationId, first: targets[0].installation.id })
  }
  const entries = [...last].flatMap(([item, { id, first }]): [string, string][] => (id === first ? [] : [[item, id]]))
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** The installations that open a link: the one whose connector the agent last used for its item, then settings order. */
export function linkTargets(installations: LinkInstallation[], lastUsed: LastUsed, href: string): LinkTarget[] {
  const found = matches(installations, href)
  if (found.length < 2) return found
  const first = lastUsed[itemKey(found)]
  const ordered = first ? [...found.filter((t) => t.installation.id === first), ...found.filter((t) => t.installation.id !== first)] : found
  return ordered.map((t) => {
    const several = found.filter((o) => o.installation.appId === t.installation.appId).length > 1
    return several && t.installation.label ? { ...t, label: t.installation.label } : t
  })
}
