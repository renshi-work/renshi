import type { BrowserId } from '../../../shared/core/ids'
import { siteViewOf, type BrowserSettings, type SiteView } from '../shared'
import { createStore, useStore } from '@/lib/store'

/*
 * Site views in the renderer, pure but for the notice store (CLAUDE.md here): what the address bar's button offers, the
 * name a page is added under, the views the workspace lists, and the row under the toolbar after Add or Remove.
 */

/** A web page: only those can be a view (not a new tab, a file or an error page). */
export const isWebPage = (url: string): boolean => /^https?:\/\//i.test(url)

/**
 * What the address bar's button (and the ⋯ item, the palette's row) offers on this page: nothing on a Private browser
 * (`identity` unset) or off the web, Add as a view, or Remove view when the project has a view of this page.
 */
export type SiteViewOffer = { kind: 'none' } | { kind: 'add' } | { kind: 'remove'; view: SiteView }

export function siteViewOffer({ identity, url, views }: { identity?: string; url: string; views?: readonly SiteView[] }): SiteViewOffer {
  if (!identity || !isWebPage(url)) return { kind: 'none' }
  const view = siteViewOf(views, identity, url)
  return view ? { kind: 'remove', view } : { kind: 'add' }
}

/** The name a page is added under: its title, else its site; 40 characters at most (main cuts it the same way). */
export function pageViewName(title: string, url: string): string {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, 40).trim()
  if (clean) return clean
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 40)
  }
}

/** The project's views the workspace lists, in order: those whose identity still exists. */
export function listedSiteViews(settings: Pick<BrowserSettings, 'browserIdentities' | 'projects'>, project: string): SiteView[] {
  const views = settings.projects[project]?.siteViews ?? []
  return views.filter((v) => settings.browserIdentities.some((i) => i.id === v.identity))
}

/** The row under the toolbar after Add as a view or Remove view: what was done, with Undo. */
export interface SiteViewNotice {
  kind: 'added' | 'removed'
  /** The view as it was: Undo removes it, or puts it back under its own id. */
  view: SiteView
  project: string
  /** The page the browser was on: the row goes when the browser goes to another page. */
  url: string
  /** A removed view's place in the project's list: Undo puts it back there. */
  index?: number
}

/**
 * The row's words around the view's name (shown bold): "Added ‹Tidemail› as a view in harbour-ops. Open it from the
 * workspace's + menu: it starts a browser on Work, on this page." `compact` (a narrow panel) keeps the first sentence.
 */
export function siteViewNoticeText(
  notice: Pick<SiteViewNotice, 'kind' | 'view'>,
  { projectName, identityName, compact }: { projectName: string; identityName?: string; compact: boolean }
): { before: string; name: string; after: string } {
  const name = notice.view.name
  if (notice.kind === 'removed') return { before: 'Removed the view ', name, after: ` from ${projectName}.` }
  const more = compact ? '' : ` Open it from the workspace’s + menu: it starts a browser${identityName ? ` on ${identityName}` : ''}, on this page.`
  return { before: 'Added ', name, after: ` as a view in ${projectName}.${more}` }
}

/** An address without its hash: the row stays while the page is the same up to it. */
export const samePage = (a: string, b: string): boolean => a.replace(/#.*$/, '') === b.replace(/#.*$/, '')

// Each browser's row, for the launch: it is back when the browser shows again.
const notices = createStore<Partial<Record<BrowserId, SiteViewNotice>>>({})

export function noteSiteView(browserId: BrowserId, notice: SiteViewNotice): void {
  notices.set((s) => ({ ...s, [browserId]: notice }))
}

export function clearSiteViewNotice(browserId: BrowserId): void {
  notices.set((s) => {
    if (!s[browserId]) return s
    const next = { ...s }
    delete next[browserId]
    return next
  })
}

export const readSiteViewNotice = (browserId: BrowserId): SiteViewNotice | undefined => notices.get()[browserId]

export const useSiteViewNotice = (browserId: BrowserId): SiteViewNotice | undefined => useStore(notices, (s) => s[browserId])
