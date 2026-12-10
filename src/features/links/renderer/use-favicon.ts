import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useSettings } from '@/hooks/use-settings'
import { knownFavicon, loadFavicon, originOf, subscribeFavicons } from './favicons'

/**
 * Who wrote the link decides whether its site may be contacted for its icon:
 * - `user`: the user typed or pasted it (their messages): the icon is fetched.
 * - `agent`: the agent wrote it, maybe told to by a page or ticket it read. Contacting the site
 *   would tell its owner the address the moment the answer shows (data hidden in a made-up
 *   subdomain leaks that way), so only sites the user gave are fetched: the ones they linked
 *   themselves (already in the cache) and the project environments' addresses from
 *   Settings. Any other site gets the globe.
 */
export type LinkAuthor = 'user' | 'agent'

/** The icon for `url`'s site: a data URL, null (none, or not allowed to ask), undefined while asked. */
export function useFavicon(url: string, author: LinkAuthor): string | null | undefined {
  const settings = useSettings()
  const trusted = useMemo(() => settingsOrigins(settings), [settings])
  const origin = originOf(url)
  const allowed = author === 'user' || (!!origin && trusted.has(origin))
  const icon = useSyncExternalStore(subscribeFavicons, () => knownFavicon(url))
  useEffect(() => {
    if (allowed && icon === undefined) void loadFavicon(url)
  }, [allowed, icon, url])
  return icon === undefined && !allowed ? null : icon
}

/** The sites the user entered in Settings: each project environment's URL. */
function settingsOrigins(settings: { projects?: Record<string, { environments?: Array<{ url?: string }> }> }): Set<string> {
  const urls = Object.values(settings.projects ?? {}).flatMap((project) => (project.environments ?? []).map((environment) => environment.url))
  return new Set(urls.flatMap((url) => (url ? [originOf(url)] : [])).filter((origin): origin is string => !!origin))
}
