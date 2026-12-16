import type { ComponentType, ReactNode } from 'react'
import { report } from '@/lib/report'
import { AppIcon } from './OpenInButton'
import { openInClient } from './client'
import { useOpenInApps } from './use-open-in-apps'

/**
 * The "Open in ▸" submenu's rows for one file or folder of the session's folder: the installed editors, and for a folder
 * the terminals too (the file manager has its own row, "Show in Finder"). `Item` is the menu's own item, a context
 * menu's or a dropdown's. Picking one here leaves the session bar's app as it is. Nothing while no app is known:
 * `useCanOpenIn` says whether to offer the submenu.
 */
export function OpenInItems({ sessionId, path, folder = false, Item }: {
  sessionId: string
  /** Relative to the session's folder. */
  path: string
  folder?: boolean
  Item: ComponentType<{ onSelect: () => void; children: ReactNode }>
}) {
  return useAppsFor(folder).map((app) => (
    <Item key={app.id} onSelect={() => report(openInClient.openPath(sessionId, path, app.id), `Could not open it in ${app.name}`)}>
      <AppIcon app={app} />
      {app.name}
    </Item>
  ))
}

/** Whether `OpenInItems` has any row. */
export const useCanOpenIn = (folder = false): boolean => useAppsFor(folder).length > 0

function useAppsFor(folder: boolean) {
  return useOpenInApps().filter((app) => app.kind === 'editor' || (folder && app.kind === 'terminal'))
}
