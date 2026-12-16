import { useContext } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { AppLinksContext, type AppLinkTarget } from '@/lib/app-links'
import { systemClient } from '@/lib/clients'
import { useLinkBrowsers, type LinkBrowsers } from '@/lib/link-browsers'
import { isWebUrl } from '../../../shared/core/links'
import { linkPlace, type LinkPlace } from './link-places'

const bare = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/$/, '')
/** Whether a link's words are its address, its scheme left out or not (`www.acme.com`): no name for a tab. */
const isAddress = (words: string, href: string) => isWebUrl(words) || bare(words) === bare(href)

/** Opens a link in one place. `words`, the link's, name an app's tab until the page says. */
export function openLinkAt(place: LinkPlace, href: string, words: string | undefined, browsers: LinkBrowsers | null) {
  if (place.kind === 'app') return place.app.open(words && !isAddress(words, href) ? words : undefined)
  if (place.kind === 'main') return void systemClient.openExternal(href).catch(() => undefined)
  return place.on ? place.on.open(href) : browsers?.renshi?.open(href)
}

export interface LinkClick {
  /** The link's own words. */
  words?: string
  /** The installed apps that know the link. */
  apps: AppLinkTarget[]
  browsers: LinkBrowsers | null
  /** With ⌘/Ctrl: the browser a plain click does not use. */
  modified?: boolean
}

/** A click on a link: the first installed app that knows it, else the browser the user chose; with ⌘/Ctrl the other one. */
export function openLink(href: string, { words, apps, browsers, modified = false }: LinkClick) {
  openLinkAt(linkPlace(apps, browsers, modified), href, words, browsers)
}

/**
 * Opens a link of the chat as a plain click on a `ChatLink` would, for a link that is not one (a page shown in the chat
 * asked for it: it only gives the address). Anything but an http(s) address does nothing. Keeps its identity.
 */
export function useOpenChatLink(): (href: string) => void {
  const apps = useContext(AppLinksContext)
  const browsers = useLinkBrowsers()
  return useStableCallback((href: string) => {
    if (isWebUrl(href)) openLink(href, { apps: apps?.targets(href) ?? [], browsers })
  })
}
