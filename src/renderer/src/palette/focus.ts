import type { BrowserId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import { WORKSPACE_TAB_LABELS } from '../../../shared/core/workspace-tabs'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import type { RowArea } from './rank'
import { pillTarget, readPills, type PillKey } from '@/workspace/pills'

/**
 * Where the keyboard was when the palette opened: in a session its chat, or what its workspace shows; `app`, an app's
 * page (its place, the window's command store's: `pageOnScreen` of features/apps), in a session's workspace or as the
 * screen (a sidebar view, the full app).
 */
export type PaletteFocus =
  | { area: 'chat' }
  | { area: 'browser'; id: BrowserId }
  | { area: 'terminal' }
  | { area: 'document'; tab: WorkspaceTab }
  | { area: 'workspace'; view: string }
  | { area: 'app'; place: string; installation?: string }

/** The rows ranked first at equal match: an app page's commands for its focus, else the focused area's. */
export const focusArea = (focus: PaletteFocus): RowArea => (focus.area === 'app' ? 'page' : focus.area)

export function focusOf(shown: PillKey | null): PaletteFocus {
  const target = shown && pillTarget(shown)
  switch (target?.kind) {
    case 'browser':
      return { area: 'browser', id: target.id }
    case 'terminal':
      return { area: 'terminal' }
    case 'tab':
      return { area: 'document', tab: target.tab }
    case 'app':
      return { area: 'workspace', view: target.value }
    default:
      return { area: 'chat' }
  }
}

/**
 * Read as the palette opens, before it takes the focus. `page`: the keyboard was in a browser's page (a native view:
 * nothing here has the focus then). `app`: the app's page on screen, if any: in a session it is the focus when the
 * keyboard is in the workspace; outside one it is the screen.
 */
export function readPaletteFocus(session: SessionMeta | null, page?: true, app?: { place: string; installation?: string }): PaletteFocus {
  const appFocus = app && { area: 'app' as const, place: app.place, ...(app.installation && { installation: app.installation }) }
  if (!session) return appFocus ?? { area: 'chat' }
  const inWorkspace = page || !!document.activeElement?.closest('[data-workspace]')
  if (!inWorkspace) return { area: 'chat' }
  return (!page && appFocus) || focusOf(readPills(session.id).shown)
}

/** A page's address as the context line shows it: "localhost:5173/orders". */
export function pageAddress(url: string | undefined): string {
  if (!url || !/^https?:/.test(url)) return 'Browser'
  const { host, pathname } = new URL(url)
  return host + (pathname === '/' ? '' : pathname)
}

/** The last part of the context line: what the first commands act on. */
export function focusLabel(focus: PaletteFocus, names: { chat: string; url?: string; view?: string; page?: string }): string {
  switch (focus.area) {
    case 'chat':
      return names.chat
    case 'browser':
      return pageAddress(names.url)
    case 'terminal':
      return 'Terminal'
    case 'document':
      return WORKSPACE_TAB_LABELS[focus.tab]
    case 'workspace':
      return names.view ?? 'Workspace'
    case 'app':
      return names.page ?? 'App'
  }
}

