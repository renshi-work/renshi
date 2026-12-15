import type { BrowserId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import { WORKSPACE_TAB_LABELS } from '../../../shared/core/workspace-tabs'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { pillTarget, readPills, type PillKey } from '@/workspace/pills'

/** Where the keyboard was in a session when the palette opened: its chat, or what its workspace shows. */
export type PaletteFocus = { area: 'chat' } | { area: 'browser'; id: BrowserId } | { area: 'terminal' } | { area: 'document'; tab: WorkspaceTab } | { area: 'workspace'; view: string }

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

/** Read as the palette opens, before it takes the focus. `page`: the keyboard was in a browser's page (a native view: nothing here has the focus then). */
export function readPaletteFocus(session: SessionMeta | null, page?: true): PaletteFocus {
  const inWorkspace = page || !!document.activeElement?.closest('[data-workspace]')
  return inWorkspace && session ? focusOf(readPills(session.id).shown) : { area: 'chat' }
}

/** A page's address as the context line shows it: "localhost:5173/orders". */
export function pageAddress(url: string | undefined): string {
  if (!url || !/^https?:/.test(url)) return 'Browser'
  const { host, pathname } = new URL(url)
  return host + (pathname === '/' ? '' : pathname)
}

/** The last part of the context line: what the first commands act on. */
export function focusLabel(focus: PaletteFocus, names: { chat: string; url?: string; view?: string }): string {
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
  }
}

