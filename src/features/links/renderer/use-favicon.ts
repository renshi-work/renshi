import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useSettings } from '@/hooks/use-settings'
import { mayAskFavicon, type LinkAuthor } from './favicon-rule'
import { knownFavicon, loadFavicon, subscribeFavicons } from './favicons'

export type { LinkAuthor }

/** The icon for `url`'s site: a data URL, null (none, or not allowed to ask: `mayAskFavicon`), undefined while asked. */
export function useFavicon(url: string, author: LinkAuthor): string | null | undefined {
  const settings = useSettings()
  const allowed = useMemo(() => mayAskFavicon(url, author, settings), [url, author, settings])
  const icon = useSyncExternalStore(subscribeFavicons, () => knownFavicon(url))
  useEffect(() => {
    if (allowed && icon === undefined) void loadFavicon(url)
  }, [allowed, icon, url])
  return icon === undefined && !allowed ? null : icon
}
