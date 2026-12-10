import { AppWindowIcon } from 'lucide-react'
import type { AppItem } from '../../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { useSettings } from '@/hooks/use-settings'
import { AppLogo } from '../AppLogo'
import { appItemInstallationLabel } from '../apps'
import { useAppIcon } from '../use-app-icons'
import { appViewActions } from '../views/app-views'
import { AppItemAttachmentDetails } from './AppItemAttachmentDetails'

/** The app-item kind of Attachable (an app's item handed to a chat), as the renderer shows it. */
export const appItemRendererKind: RendererKind<AppItem> = {
  label: 'App item',
  icon: AppWindowIcon,
  tabLabel: (a) => a.installation?.name ?? a.app.name,
  summary: (a) => [a.item.kind, a.item.meta].filter(Boolean).join(' · '),
  // Its pill opens the item in its app (`open`); this is only where a stray reveal lands.
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  // In its app, at its page there; else its page on the web.
  open: (a, { openExternal }) => () => {
    if (a.installation) appViewActions()?.open(a.installation.id, a.item.path)
    else if (a.item.url) openExternal(a.item.url)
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
    Details: function AppItemDetails({ attachable }: PillDetailsProps<AppItem>) {
      return <AppItemAttachmentDetails artifact={attachable} />
    }
  }
}
