import { renderToStaticMarkup } from 'react-dom/server'
import type { AppLinkTarget } from '@/lib/app-links'
import { readSettings } from '@/hooks/use-settings'
import { ignore } from '@/lib/report'
import { mayAskFavicon, type LinkAuthor } from './favicon-rule'
import { FALLBACK_ICON, knownFavicon, loadFavicon, subscribeFavicons } from './favicons'

/** How long a link's site stays the same before its icon is asked for: typing one makes a new site at each key. */
const ICON_DELAY_MS = 400

const cleanups = new WeakMap<Node, () => void>()

/**
 * `LinkFavicon` for an editor's widget (plain DOM): the site's icon, a globe until it arrives, when there is none or
 * when it may not be asked (`mayAskFavicon`). `releaseLinkIcon` when the widget goes.
 */
export function linkIcon(url: string, author: LinkAuthor, className: string): HTMLElement {
  const element = document.createElement('span')
  element.className = className
  element.contentEditable = 'false'
  element.setAttribute('aria-hidden', 'true')
  let shown: string | null | undefined
  const show = () => {
    const icon = knownFavicon(url) ?? null
    if (icon === shown) return
    shown = icon
    if (!icon) {
      element.innerHTML = FALLBACK_ICON
      return
    }
    const img = document.createElement('img')
    img.alt = ''
    img.draggable = false
    img.src = icon
    img.onerror = () => (element.innerHTML = FALLBACK_ICON)
    element.replaceChildren(img)
  }
  show()
  const unsubscribe = subscribeFavicons(show)
  const timer = window.setTimeout(() => {
    if (element.isConnected && knownFavicon(url) === undefined && mayAskFavicon(url, author, readSettings())) void loadFavicon(url).catch(ignore)
  }, ICON_DELAY_MS)
  cleanups.set(element, () => {
    window.clearTimeout(timer)
    unsubscribe()
  })
  return element
}

const logos = new WeakMap<AppLinkTarget, string>()

/** The markup of an app's logo, drawn once per target: an editor asks for it at each key typed. */
export function appLogoMarkup(app: AppLinkTarget): string {
  let markup = logos.get(app)
  if (markup === undefined) logos.set(app, (markup = renderToStaticMarkup(app.icon)))
  return markup
}

/** The same with the logo of the app that opens the link: its site is never asked. */
export function linkAppIcon(app: AppLinkTarget, className: string): HTMLElement {
  const element = document.createElement('span')
  element.className = className
  element.contentEditable = 'false'
  element.setAttribute('aria-hidden', 'true')
  element.innerHTML = appLogoMarkup(app)
  return element
}

/** The widget's `destroy`. */
export function releaseLinkIcon(element: Node) {
  cleanups.get(element)?.()
  cleanups.delete(element)
}
