import type { BrowserId } from '../../../shared/core/ids'
import { siteViewOf, type SiteView } from '../shared'
import { applySettings } from '@/hooks/use-settings'
import { clearSiteViewNotice, noteSiteView, readSiteViewNotice } from './site-views'

/*
 * Adding and removing site views (`siteView.*` settings actions), and the row under the toolbar that says so with Undo.
 * Each throws main's readable refusal.
 */

/** Where the row goes: a browser and the page it is on. */
export interface NoticeAt {
  browserId: BrowserId
  url: string
}

/** "Add as a view": the page on the browser's identity becomes a view of the project; the browser's row says so. */
export async function addSiteView(project: string, view: Omit<SiteView, 'id'>, at: NoticeAt): Promise<void> {
  const next = await applySettings({ type: 'siteView.add', project, view })
  const added = siteViewOf(next.projects[project]?.siteViews, view.identity, view.url)
  if (added) noteSiteView(at.browserId, { kind: 'added', view: added, project, url: at.url })
}

/** Remove view: gone from the project; the row (on the browser on screen, when there is one) offers it back. */
export async function removeSiteView(project: string, view: SiteView, at?: NoticeAt): Promise<void> {
  await applySettings({ type: 'siteView.remove', project, id: view.id })
  if (at) noteSiteView(at.browserId, { kind: 'removed', view, project, url: at.url })
}

export const renameSiteView = (project: string, id: string, name: string) => applySettings({ type: 'siteView.rename', project, id, name })

/** The row's Undo: an added view removed, a removed one put back as it was (its id too). The row goes either way. */
export async function undoSiteView(browserId: BrowserId): Promise<void> {
  const notice = readSiteViewNotice(browserId)
  if (!notice) return
  clearSiteViewNotice(browserId)
  const { project, view } = notice
  if (notice.kind === 'added') await applySettings({ type: 'siteView.remove', project, id: view.id })
  else await applySettings({ type: 'siteView.add', project, view })
}
