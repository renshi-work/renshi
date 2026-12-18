import { AppWindowIcon } from 'lucide-react'
import { appItemTitle } from '../../../../shared/core/app-items'
import type { AppItem } from '../../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { readSettings, useSettings } from '@/hooks/use-settings'
import { AppLogo } from '../AppLogo'
import { appItemInstallationLabel } from '../apps'
import { openAbsentAppPage, openAppPages } from '../pages/app-pages'
import { useAppIcon } from '../use-app-icons'
import { appViewActions } from '../views/app-views'
import { AppItemAttachmentDetails } from './AppItemAttachmentDetails'

/** The app-item kind of Attachable (an app's item handed to a chat), as the renderer shows it. */
export const appItemRendererKind: RendererKind<AppItem> = {
  label: 'App item',
  icon: AppWindowIcon,
  tabLabel: (a) => a.installation?.name ?? a.app.name,
  summary: (a) => [a.item.kind, a.item.meta].filter(Boolean).join(' · '),
  thumbnail: (a) => a.item.image,
  // Its pill opens the item in its app (`open`); this is only where a stray reveal lands.
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  // In its app, in a tab of this session's workspace; the app itself when the item has no page there. Without the app
  // (uninstalled since): a tab saying so, with Install; an item with only a page on the web, that page.
  open: ({ app, installation, item }, { sessionId, openExternal }) => () => {
    const { path, url, key, title } = item
    const name = [key, title].filter(Boolean).join(' ')
    if (installation && readSettings().apps.some((i) => i.id === installation.id)) {
      if (path) openAppPages(sessionId, [{ installationId: installation.id, path, url, name }], 'user')
      else appViewActions()?.open(installation.id)
    } else if (installation && (path || !url)) {
      openAbsentAppPage(sessionId, { installationId: installation.id, path: path || '/', url, name, absent: { app: app.id, appName: app.name, kept: appItemTitle(item) } })
    } else if (url) openExternal(url)
  },
  pill: {
    Icon: function AppItemIcon({ attachable }) {
      const icon = useAppIcon(attachable.app.id)
      return <AppLogo icon={icon} name={attachable.app.name} />
    },
    Label: function AppItemLabel({ attachable }) {
      const settings = useSettings()
      const installation = appItemInstallationLabel(settings, attachable)
      return (
        <>
          {attachable.item.key && <span className="font-mono">{attachable.item.key} </span>}
          {attachable.item.title}
          {installation && <span className="text-muted-foreground"> · {installation}</span>}
        </>
      )
    },
    Details: function AppItemDetails({ attachable, thumbnail }: PillDetailsProps<AppItem>) {
      return <AppItemAttachmentDetails artifact={attachable} thumbnail={thumbnail} />
    }
  }
}
