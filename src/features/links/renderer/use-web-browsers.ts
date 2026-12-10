import { useEffect, useState } from 'react'
import type { OpenInApp } from '../../open-in/shared'
import { cachedIpc } from '@/hooks/cached-ipc'
import { linksClient } from './client'

/** The installed web browsers, for a chat link's "Open in ▸". Empty until detected (once, in main). */
export const useWebBrowsers = cachedIpc<OpenInApp[]>(() => linksClient.browsers(), [])

// The last name main gave, shown at once while the next answer comes (the default rarely changes).
let lastDefault: string | null = null

/** The default browser's short name, asked again on each mount (each time a link card opens); null when unknown. */
export function useDefaultBrowser(): string | null {
  const [name, setName] = useState(lastDefault)
  useEffect(() => {
    let live = true
    linksClient.defaultBrowser().then(
      (next) => {
        lastDefault = next
        if (live) setName(next)
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return name
}
