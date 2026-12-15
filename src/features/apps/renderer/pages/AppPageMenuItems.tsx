import { useEffect, useRef } from 'react'
import { CopyIcon, ExternalLinkIcon, PlusIcon, SettingsIcon } from 'lucide-react'
import { ContextMenuItem, ContextMenuSeparator } from '@renshi/design/components/context-menu'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { dispatchPills } from '@/workspace/pills'
import { useDefaultBrowser } from '../../../links/renderer'
import { appViewActions, openAddView } from '../views/app-views'
import type { AppPageTabProps } from './AppPageHost'
import { appPagePill } from './app-pages'

/**
 * An item's tab's own menu: Add as view… (its page's dialog, the tab shown first), the item's address when it is known
 * (Copy link, Open in ‹default browser›), App settings. Nothing to rename or remove: the tab is not saved.
 */
export function AppPageMenuItems({ sessionId, page, installation, url, missing }: AppPageTabProps) {
  const browser = useDefaultBrowser()
  // The dialog opens once the menu is gone, which gives the focus back to the pill as it leaves: the name field keeps it.
  const adding = useRef(false)
  useEffect(
    () => () => {
      if (adding.current) setTimeout(() => openAddView(page.id))
    },
    [page.id]
  )
  const addAsView = () => {
    dispatchPills(sessionId, { type: 'open', key: appPagePill(page.id) })
    adding.current = true
  }
  return (
    <>
      {!missing && (
        <ContextMenuItem onSelect={addAsView}>
          <PlusIcon />
          Add as view…
        </ContextMenuItem>
      )}
      {url && (
        <>
          <ContextMenuItem onSelect={() => report(navigator.clipboard.writeText(url), 'Could not copy')}>
            <CopyIcon />
            Copy link
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => report(systemClient.openExternal(url), 'Could not open the link')}>
            <ExternalLinkIcon />
            Open in {browser ?? 'default browser'}
          </ContextMenuItem>
        </>
      )}
      {(!missing || url) && <ContextMenuSeparator />}
      <ContextMenuItem onSelect={() => appViewActions()?.settings(installation.id)}>
        <SettingsIcon />
        App settings
      </ContextMenuItem>
    </>
  )
}
