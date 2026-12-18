import type { DynamicWorkspaceTabs } from '@/workspace/tab-entry'
import { AppViewMark } from '../views/AppViewPill'
import { AbsentAppMark, AbsentAppPage } from './AbsentAppPage'
import { AppPageHost } from './AppPageHost'
import { AppPageMenuItems } from './AppPageMenuItems'
import { appPagePill, appPages, appPagesVersion, appPageState, dropAppPage, pageInstallation, subscribeAppPages } from './app-pages'

/**
 * The app pages open in a session, one pill each (`app:page:<id>`), kept until closed: never listed, never renamed. It
 * looks like a view's pill: the app's logo and the page's name, cut at the same width. One opened while its app was not
 * installed is named after the app and says so (`AbsentAppPage`), until the app is installed again.
 */
export const appPageTabs: DynamicWorkspaceTabs = {
  subscribe: subscribeAppPages,
  version: appPagesVersion,
  tabs: ({ id: sessionId, project, settings }) =>
    appPages(sessionId).flatMap((page) => {
      const value = appPagePill(page.id)
      const installation = pageInstallation(page, settings.apps)
      if (!installation) {
        if (!page.absent) return []
        const { appName } = page.absent
        return {
          value,
          name: appName,
          app: appName,
          unlisted: true,
          icon: (on) => <AbsentAppMark absent={page.absent!} shown={on} />,
          label: () => <span className="max-w-32 truncate">{appName}</span>,
          menu: () => null,
          onClosed: () => dropAppPage(sessionId, page.id),
          panel: () => <AbsentAppPage absent={page.absent!} url={page.url} />
        }
      }
      const shown = { sessionId, project, page, installation, ...appPageState(page, installation) }
      return {
        value,
        name: shown.name,
        app: installation.name,
        unlisted: true,
        icon: (on) => <AppViewMark installation={installation} shown={on} />,
        label: () => <span className="max-w-32 truncate">{shown.name}</span>,
        menu: () => <AppPageMenuItems {...shown} />,
        onClosed: () => dropAppPage(sessionId, page.id),
        panel: () => <AppPageHost {...shown} />
      }
    })
}
