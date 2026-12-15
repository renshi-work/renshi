import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ShownAppPage } from '../../shared'
import { appsClient } from '../client'
import { onShownPage, shownAppPage } from './app-pages'

/** Tells main which app page is on screen in a session's workspace: `value` is the shown pill's key, null while hidden. */
export function useShownAppPage(sessionId: string, value: string | null): void {
  const subscribe = useCallback((listener: () => void) => onShownPage(sessionId, value, listener), [sessionId, value])
  // As one string: the same page again (another page's news) tells main nothing.
  const shown = useSyncExternalStore(subscribe, () => JSON.stringify(value && shownAppPage(sessionId, value)))
  useEffect(() => {
    appsClient.pageShown(sessionId, JSON.parse(shown) as ShownAppPage | null)
  }, [sessionId, shown])
  // The session leaves the screen.
  useEffect(() => () => appsClient.pageShown(sessionId, null), [sessionId])
}
