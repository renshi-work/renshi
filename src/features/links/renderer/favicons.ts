import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { Globe } from 'lucide-react'
import { linksClient } from './client'

/**
 * Site icons by origin, for the whole window: a data URL, null when the site has none, a promise
 * while asked. Fetching one makes main contact that site, so only links the user wrote ask
 * (`loadFavicon`); a link the agent wrote only shows an icon already here (`useFavicon`).
 */
const icons = new Map<string, string | null | Promise<string | null>>()
const listeners = new Set<() => void>()

/** For `useSyncExternalStore`: called whenever an icon arrives. */
export function subscribeFavicons(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What stands in for a site's icon until it arrives, or when it has none. */
export const FALLBACK_ICON = renderToStaticMarkup(createElement(Globe, { 'aria-hidden': true }))

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/** The icon already known for `url`'s site: a data URL, null (none), or undefined (not asked yet / on its way). */
export function knownFavicon(url: string): string | null | undefined {
  const icon = icons.get(originOf(url) ?? '')
  return typeof icon === 'string' || icon === null ? icon : undefined
}

/** Asks main once per origin (it fetches the site's own icon). */
export function loadFavicon(url: string): Promise<string | null> {
  const origin = originOf(url)
  if (!origin) return Promise.resolve(null)
  const known = icons.get(origin)
  if (known !== undefined) return Promise.resolve(known)
  // A failed call (main not answering) is not an answer: the next link asks again.
  const request = linksClient.favicon(url).then(
    (icon) => {
      icons.set(origin, icon)
      for (const listener of listeners) listener()
      return icon
    },
    () => (icons.delete(origin), null)
  )
  icons.set(origin, request)
  return request
}
