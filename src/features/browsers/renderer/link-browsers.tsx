import { useMemo } from 'react'
import { sessionChannel } from '@/commands/session-channel'
import { useSettings } from '@/hooks/use-settings'
import { useStableCallback } from '@/hooks/use-stable-callback'
import type { LinkBrowsers, LinkBrowserTarget } from '@/lib/link-browsers'
import { report } from '@/lib/report'
import type { BrowserSettings, LinkBrowser } from '../shared'
import { BrowserKindMark } from './BrowserKindMark'
import { lastShownBrowser } from './browsers'
import { browsersClient } from './client'

/** The row of Settings → Browser that says where links open. */
export const LINKS_ROW = 'open-links-in'

/** Opens a link in the session on Private or an identity, in a browser nobody drives (main decides which), and shows it. */
export function openLinkOn(sessionId: string, url: string, on: LinkBrowser) {
  const opened = browsersClient.openLink(sessionId, url, on, lastShownBrowser(sessionId))
  report(opened.then((id) => sessionChannel.post(sessionId, { kind: 'show-browser', id })), 'Could not open the link')
}

/** What the links read of the settings: where they open, and the identities' names. */
type Choice = { linksOpenIn: BrowserSettings['linksOpenIn']; identities: { id: string; name: string }[] }

/** The targets links can be sent to (Private, then the identities) and the one chosen; null: the main browser. */
export function linkTargets({ linksOpenIn, identities }: Choice, open: (url: string, on: LinkBrowser) => void): { chosen: LinkBrowserTarget | null; all: LinkBrowserTarget[] } {
  const all: LinkBrowserTarget[] = [
    { id: 'private', name: 'Private', icon: <BrowserKindMark kind="private" />, open: (url) => open(url, { kind: 'private' }) },
    ...identities.map(({ id, name }) => ({ id, name, icon: <BrowserKindMark kind="identity" />, open: (url: string) => open(url, { kind: 'identity', identity: id }) }))
  ]
  if (!linksOpenIn || linksOpenIn.kind === 'main') return { chosen: null, all }
  // Main turns a deleted identity into Private; should one be gone all the same, never another identity's sign-ins.
  const chosen = linksOpenIn.kind === 'identity' ? all.find((b) => b.id === linksOpenIn.identity) : undefined
  return { chosen: chosen ?? all[0], all }
}

/**
 * The browsers the links of a chat, or of the session's workspace, open in, for `LinkBrowsersContext`. `open`: Renshi's
 * browser at hand, for ⌘/Ctrl-click while links open in the main browser; left out for a chat without Renshi's browser.
 * Every link reads it, so it stays the same object until the choice or the identities' names change.
 */
export function useSessionLinkBrowsers({ sessionId, open, onSettings }: { sessionId: string; open?: (url: string) => void; onSettings: (page: 'browser', row: string) => void }): LinkBrowsers {
  const { linksOpenIn, browserIdentities } = useSettings()
  const key = JSON.stringify({ linksOpenIn, identities: browserIdentities.map(({ id, name }) => ({ id, name })) } satisfies Choice)
  const openAtHand = useStableCallback((url: string) => open?.(url))
  const settings = useStableCallback(() => onSettings('browser', LINKS_ROW))
  const hasBrowser = !!open
  return useMemo(
    () => ({
      ...(hasBrowser && { renshi: { ...linkTargets(JSON.parse(key) as Choice, (url, on) => openLinkOn(sessionId, url, on)), open: openAtHand } }),
      onSettings: settings
    }),
    [sessionId, key, hasBrowser, openAtHand, settings]
  )
}
