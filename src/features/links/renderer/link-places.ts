import type { AppLinkTarget } from '@/lib/app-links'
import type { LinkBrowsers, LinkBrowserTarget } from '@/lib/link-browsers'

/** Where a link opens: an installed app that knows it, the computer's default browser, or Renshi's (`on`: null = the one at hand). */
export type LinkPlace = { kind: 'app'; app: AppLinkTarget } | { kind: 'main' } | { kind: 'renshi'; on: LinkBrowserTarget | null }

/**
 * The browsers a link opens in, as the user chose: `first` on a plain click (unless an app knows it), `other` with
 * ⌘/Ctrl, which is always a browser. The same when there is no choice: a chat without Renshi's browser, an app's page.
 */
export function linkBrowserPlaces(browsers: LinkBrowsers | null): { first: LinkPlace; other: LinkPlace } {
  const main: LinkPlace = { kind: 'main' }
  if (!browsers?.renshi) return { first: main, other: main }
  const { chosen } = browsers.renshi
  return chosen ? { first: { kind: 'renshi', on: chosen }, other: main } : { first: main, other: { kind: 'renshi', on: null } }
}

/** Where a click on a link goes: `modified` with ⌘/Ctrl. */
export function linkPlace(apps: AppLinkTarget[], browsers: LinkBrowsers | null, modified: boolean): LinkPlace {
  const { first, other } = linkBrowserPlaces(browsers)
  if (modified) return other
  return apps[0] ? { kind: 'app', app: apps[0] } : first
}
