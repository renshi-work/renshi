import type { ShownAppPage } from '../shared'

/** The app page on screen in each session's workspace, as the window last said (`pageShown`): "this one". */
const shown = new Map<string, ShownAppPage>()

export function setShownPage(sessionId: string, page: ShownAppPage | null) {
  if (page) shown.set(sessionId, page)
  else shown.delete(sessionId)
}

export const shownPage = (sessionId: string): ShownAppPage | undefined => shown.get(sessionId)
