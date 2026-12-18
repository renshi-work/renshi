import { randomUUID } from 'node:crypto'
import { cleanBrowserName, siteViewOf, type SiteView } from '../../shared'
import { checkBookmarkUrl } from './bookmarks'
import type { BrowserProjectSettings as ProjectSettings, BrowserSettings as Settings } from './types'

/**
 * Site views: the user's own shortcuts to a page on an identity, kept per project (`ProjectSettings.siteViews`), in the
 * order they were added. Opening one opens a new browser named after it (`browsers.open` with a name).
 */

/** A favicon kept with a view: a data URL of an image, under 64 KB (as a tab's); anything else is dropped. */
const MAX_FAVICON_CHARS = 64 * 1024

const own = (settings: Settings, project: string): ProjectSettings => settings.projects[project] ?? {}

const viewsOf = (settings: Settings, project: string): SiteView[] => own(settings, project).siteViews ?? []

const withViews = (settings: Settings, project: string, list: SiteView[]): Partial<Settings> => ({
  projects: { ...settings.projects, [project]: { ...own(settings, project), siteViews: list.length ? list : undefined } }
})

function viewOrThrow(settings: Settings, project: string, id: string): SiteView {
  const view = viewsOf(settings, project).find((v) => v.id === id)
  if (!view) throw new Error('That view no longer exists.')
  return view
}

/** A page title as a view's name: spaces collapsed, cut to a browser name's 40 characters. */
const titleAsName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 40).trim()

const checkFavicon = (favicon: string | undefined) =>
  favicon && favicon.startsWith('data:image/') && favicon.length <= MAX_FAVICON_CHARS ? favicon : undefined

/**
 * Adds a view of a page on an identity to the project, last. Nothing is asked: the name is the page's title (cut to 40
 * characters), else its site. A view of that page on that identity already there (its address up to the hash) is
 * refused, so neither the telemetry nor the row's "Added…" counts it. `id` and `index`: an Undo of Remove view puts the
 * same view back where it was.
 */
export function addSiteView(settings: Settings, project: string, input: Omit<SiteView, 'id'> & { id?: string }, index?: number): Partial<Settings> {
  if (!settings.browserIdentities.some((i) => i.id === input.identity)) throw new Error('That identity no longer exists.')
  const url = checkBookmarkUrl(input.url, 'view')
  const list = viewsOf(settings, project)
  if (siteViewOf(list, input.identity, url)) throw new Error('This page is already a view of the project.')
  if (input.id && list.some((v) => v.id === input.id)) throw new Error('That view is already in the project.')
  const favicon = checkFavicon(input.favicon)
  const view: SiteView = {
    id: input.id || randomUUID(),
    identity: input.identity,
    url,
    name: titleAsName(input.name) || new URL(url).host,
    ...(favicon && { favicon })
  }
  const at = index === undefined ? list.length : Math.max(0, Math.min(list.length, Math.floor(index)))
  return withViews(settings, project, [...list.slice(0, at), view, ...list.slice(at)])
}

export function renameSiteView(settings: Settings, project: string, id: string, name: string): Partial<Settings> {
  viewOrThrow(settings, project, id)
  const clean = cleanBrowserName(name)
  if (!clean) throw new Error('Give the view a name.')
  return withViews(settings, project, viewsOf(settings, project).map((v) => (v.id === id ? { ...v, name: clean } : v)))
}

export function removeSiteView(settings: Settings, project: string, id: string): Partial<Settings> {
  viewOrThrow(settings, project, id)
  return withViews(settings, project, viewsOf(settings, project).filter((v) => v.id !== id))
}
