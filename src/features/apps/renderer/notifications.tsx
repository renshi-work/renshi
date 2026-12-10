import type { NotificationsAppsHost } from '../../notifications/renderer'
import { previewSource } from '../shared'
import { AppLogo } from './AppLogo'
import { keyRefusedLine } from './apps'
import { AppHost } from './host/AppHost'
import { ChangeAppKeyDialog } from './install/ChangeAppKeyDialog'
import { viewActions } from './runtime/app-runtime'
import { useAppIcons } from './use-app-icons'
import { appViewActions } from './views/app-views'

/** What the Notifications screen shows of the apps (features/notifications' `NotificationsAppsHost`; core hands it over). */
export const notificationsApps: NotificationsAppsHost = {
  AppLogo,
  useAppIcons,
  AppPage: function NotificationAppPage({ installation, version, path }) {
    return (
      <AppHost
        source={{ kind: 'installation', installationId: installation }}
        version={version}
        path={path}
        onLeave={(to) => appViewActions()?.open(installation, to, 'notification-center')}
      />
    )
  },
  ChangeKeyDialog: function NotificationChangeKey({ app, installation, ...props }) {
    return <ChangeAppKeyDialog of={app} holderId={installation} {...props} />
  },
  refusedKeyLine: (key, keys) => keyRefusedLine(key, true, keys),
  open: (installation, path) => appViewActions()?.open(installation, path, 'notification-center'),
  start: (objects) => viewActions()?.start(objects, {}) ?? Promise.resolve(undefined),
  // An app being built is named by its holder id (`artifact:<session>:<artifact>`).
  sourceOf: (installation) => previewSource(installation) ?? { kind: 'installation', installationId: installation }
}
