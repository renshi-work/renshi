import type { DynamicWorkspaceTabs } from '@/workspace/tab-entry'
import { AppViewMark } from '../views/AppViewPill'
import { AppPageHost } from './AppPageHost'
import { AppPageMenuItems } from './AppPageMenuItems'
import { appPagePill, appPages, appPageSeen, appPagesVersion, appPageState, appPageUnseen, dropAppPage, subscribeAppPages } from './app-pages'

/**
 * The app pages open in a session, one pill each (`app:page:<id>`), kept until closed: never listed, never renamed. It
 * looks like a view's pill: the app's logo and the page's name, cut at the same width.
 */
export const appPageTabs: DynamicWorkspaceTabs = {
  subscribe: subscribeAppPages,
  version: appPagesVersion,
  tabs: ({ id: sessionId, project, settings }) =>
    appPages(sessionId).flatMap((page) => {
      const installation = settings.apps.find((a) => a.id === page.installationId)
      if (!installation) return []
      const value = appPagePill(page.id)
      const shown = { sessionId, project, page, installation, ...appPageState(page, installation) }
      return {
        value,
        name: shown.name,
        app: installation.name,
        unlisted: true,
        icon: (on) => <AppViewMark installation={installation} shown={on} />,
        label: () => <span className="max-w-32 truncate">{shown.name}</span>,
        menu: () => <AppPageMenuItems {...shown} />,
        dot: () => (appPageUnseen(sessionId, value) ? 'new' : null),
        onShown: () => appPageSeen(sessionId, value),
        onClosed: () => dropAppPage(sessionId, page.id),
        panel: () => <AppPageHost {...shown} />
      }
    })
}
