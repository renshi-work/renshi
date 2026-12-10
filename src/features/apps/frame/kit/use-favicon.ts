import { useEffect, useSyncExternalStore } from 'react'
import { linksClient } from './links-client'

/** Who wrote a link (links' `LinkAuthor`): in an app's page, Renshi decides as for a link the agent wrote. */
export type LinkAuthor = 'user' | 'agent'

const icons = new Map<string, string | null | Promise<string | null>>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * `useFavicon` in the app's frame (main/frame-bundle.ts swaps it in for links' own): the page has no settings to tell
 * which sites the user gave, so it asks Renshi once per site, and Renshi answers as it would for a link the agent wrote (an
 * icon it already has, or that of a site the user gave: renderer/host/frame-host.ts).
 */
export function useFavicon(url: string, _author: LinkAuthor): string | null | undefined {
  const origin = originOf(url)
  const icon = useSyncExternalStore(subscribe, () => {
    const known = origin ? icons.get(origin) : null
    return typeof known === 'string' || known === null ? known : undefined
  })
  useEffect(() => {
    if (!origin || icons.has(origin)) return
    icons.set(
      origin,
      linksClient.favicon(url).then(
        (found) => {
          icons.set(origin, found)
          for (const l of [...listeners]) l()
          return found
        },
        () => (icons.delete(origin), null)
      )
    )
  }, [origin, url])
  return icon
}
