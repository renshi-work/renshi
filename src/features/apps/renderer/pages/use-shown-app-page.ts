import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ShownAppPage } from '../../shared'
import { appsClient } from '../client'
import { screenFor, subscribe as subscribeScreens } from '../commands/store'
import { onShownPage, shownAppPage } from './app-pages'

/**
 * The page shown, with what it says it shows now (SDK 1.6, `useScreenContext`) when the visible place of the session is
 * that installation's page.
 */
function shownWithScreen(sessionId: string, value: string | null): ShownAppPage | null {
  const page = value && shownAppPage(sessionId, value)
  if (!page) return null
  const screen = screenFor(sessionId)
  if (screen?.installation !== page.installationId) return page
  const { kind, label, count, query, scope } = screen.context
  return { ...page, screen: { kind, label, ...(count !== undefined && { count }), ...(query && { query }), ...(scope && { scope }) } }
}

/** Tells main which app page is on screen in a session's workspace: `value` is the shown pill's key, null while hidden. */
export function useShownAppPage(sessionId: string, value: string | null): void {
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = [onShownPage(sessionId, value, listener), subscribeScreens(listener)]
      return () => offs.forEach((off) => off())
    },
    [sessionId, value]
  )
  // As one string: the same page again (another page's news) tells main nothing.
  const shown = useSyncExternalStore(subscribe, () => JSON.stringify(shownWithScreen(sessionId, value)))
  useEffect(() => {
    appsClient.pageShown(sessionId, JSON.parse(shown) as ShownAppPage | null)
  }, [sessionId, shown])
  // The session leaves the screen.
  useEffect(() => () => appsClient.pageShown(sessionId, null), [sessionId])
}
