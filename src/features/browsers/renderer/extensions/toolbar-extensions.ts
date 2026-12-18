/**
 * What a browser's toolbar, its menus and its rows show of its identity's extensions (canvas "Browser extensions",
 * rows 1, 2, 5 and 6), pure: `ToolbarExtensions`, `ExtensionsMenu` and `ExtensionRows` draw it.
 */
import type { BrowserId } from '../../../../shared/core/ids'
import { PASSWORD_MANAGERS, type BrowserExtensionsState, type ExtensionId, type ExtensionProgress, type ToolbarExtension } from '../../shared'

/** An extension being added to an identity (from its first `adding` until it is added, fails or is canceled). */
export interface AddingExtension {
  token: string
  identity: string
  id: ExtensionId
  name: string
}

/** The toolbar's part (1a, 1b): pinned icons after the address bar, a turning place while one is added, the puzzle. */
export interface ToolbarExtensionsView {
  /** Pinned and on, in the toolbar's order; a hidden one stays, grey (5a). None in a narrow toolbar: they fold into the puzzle. */
  pinned: ToolbarExtension[]
  /** The new icon's place turns while it is added (2c). */
  adding?: AddingExtension
  /** The puzzle shows once the identity has an extension (or one is being added). */
  puzzle: boolean
}

export function toolbarExtensions(state: BrowserExtensionsState | undefined, { compact, adding }: { compact: boolean; adding?: AddingExtension }): ToolbarExtensionsView {
  const items = state?.items ?? []
  const added = adding && !items.some((i) => i.id === adding.id) ? adding : undefined
  return {
    pinned: compact ? [] : items.filter((i) => i.pinned && !i.off),
    ...(added && !compact && { adding: added }),
    puzzle: items.length > 0 || !!added
  }
}

/** One row of the puzzle menu: `off` grey with its word, `hidden` grey without a submenu (a browser a chat controls). */
export interface ExtensionsMenuRow {
  item: ToolbarExtension
  look: 'on' | 'off' | 'hidden'
}

/**
 * The puzzle menu's rows (1c, 5b): the identity's extensions in the toolbar's order. In a browser a chat controls, the
 * usable ones first, then the hidden ones, and the ones turned off are left out.
 */
export function extensionsMenuRows(state: BrowserExtensionsState | undefined): ExtensionsMenuRow[] {
  const items = state?.items ?? []
  if (!state?.controlled) return items.map((item) => ({ item, look: item.off ? 'off' : 'on' }))
  const shown = items.filter((i) => !i.off)
  return [...shown.filter((i) => !i.hidden).map((item) => ({ item, look: 'on' as const })), ...shown.filter((i) => i.hidden).map((item) => ({ item, look: 'hidden' as const }))]
}

/**
 * The line ⋯ has about extensions (1e, 6a): `manage` ("Extensions…", the identity's page) while the identity has none,
 * `private` (greyed: a Private browser has none), else none (the puzzle took over).
 */
export function moreMenuExtensions(identity: boolean, state: BrowserExtensionsState | undefined): 'manage' | 'private' | null {
  if (!identity) return 'private'
  return state?.items.length ? null : 'manage'
}

// ---- the rows under the toolbar ------------------------------------------------------------------------------------

/** The row a browser shows under its toolbar about extensions (2c, 2d, 2e, 6b); one at a time, the latest wins. */
export type ExtensionRow =
  | ({ kind: 'adding'; received?: number; total?: number } & AddingExtension)
  | ({ kind: 'added'; popup: boolean; note?: string } & AddingExtension)
  | ({ kind: 'failed'; message: string; retry: boolean } & AddingExtension)
  | { kind: 'private-store'; url: string }

export interface ExtensionRowsState {
  /** Each browser's row, until dismissed. */
  rows: Partial<Record<BrowserId, ExtensionRow>>
  /** The extensions being added, by token: every toolbar on their identity turns a place for them. */
  adding: Record<string, AddingExtension>
}

export const NO_EXTENSION_ROWS: ExtensionRowsState = { rows: {}, adding: {} }

export type ExtensionRowsEvent =
  | { type: 'progress'; progress: ExtensionProgress }
  | { type: 'private-store'; browserId: BrowserId; url: string }
  | { type: 'dismiss'; browserId: BrowserId }

/** The rows' reducer: `progress` events (the store's "Add to Chrome" names its browser), `privateStore`, a dismissal. */
export function reduceExtensionRows(state: ExtensionRowsState, event: ExtensionRowsEvent): ExtensionRowsState {
  switch (event.type) {
    case 'dismiss': {
      if (!state.rows[event.browserId]) return state
      const rows = { ...state.rows }
      delete rows[event.browserId]
      return { ...state, rows }
    }
    case 'private-store':
      return { ...state, rows: { ...state.rows, [event.browserId]: { kind: 'private-store', url: event.url } } }
    case 'progress': {
      const p = event.progress
      const base: AddingExtension = { token: p.token, identity: p.identity, id: p.id, name: p.name }
      const adding = { ...state.adding }
      if (p.phase === 'adding') adding[p.token] = base
      else delete adding[p.token]
      let rows = state.rows
      if (p.browserId) {
        const before = rows[p.browserId]
        const ours = !!before && 'token' in before && before.token === p.token
        rows = { ...rows }
        if (p.phase === 'adding') rows[p.browserId] = { kind: 'adding', ...base, received: p.received, total: p.total }
        else if (p.phase === 'added') rows[p.browserId] = { kind: 'added', ...base, popup: p.popup, ...(p.note && { note: p.note }) }
        else if (p.phase === 'failed') rows[p.browserId] = { kind: 'failed', ...base, message: p.message, retry: p.retry }
        else if (ours) delete rows[p.browserId]
      }
      return { rows, adding }
    }
  }
}

/** The one extension being added to `identity`, if any (the first one when several are). */
export function addingOn(state: ExtensionRowsState, identity: string): AddingExtension | undefined {
  return Object.values(state.adding).find((a) => a.identity === identity)
}

/** As the files feature writes a size ("6.1 MB"): imported from there, it would make a cycle between the features. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** "6.1 of 11.8 MB" ("640.0 KB of 1.2 MB" across units), "6.1 MB" while the size is not known; empty before the first bytes. */
export function addingBytes(received?: number, total?: number): string {
  if (!total) return received ? formatSize(received) : ''
  const [got, of] = [formatSize(received ?? 0), formatSize(total)]
  const unit = of.slice(of.indexOf(' '))
  return `${got.endsWith(unit) ? got.slice(0, -unit.length) : got} of ${of}`
}

/** How far the download is, 0–100, or undefined while the size is not known. */
export function addingPercent(received?: number, total?: number): number | undefined {
  if (!total) return undefined
  return Math.min(100, Math.round(((received ?? 0) / total) * 100))
}

/**
 * The button of the "added" row (2d): a password manager's next step is signing in to its account in its popup
 * ("Sign in to 1Password"), another one's is opening it; none without a popup.
 */
export function addedAction(extension: { id: ExtensionId; name: string; popup: boolean }): string | null {
  if (!extension.popup) return null
  return PASSWORD_MANAGERS.has(extension.id) ? `Sign in to ${extension.name}` : `Open ${extension.name}`
}

/** What a pinned icon is called: its action's title for the page (else its name) and its badge. */
export function extensionLabel(item: Pick<ToolbarExtension, 'name' | 'title' | 'badge' | 'hidden'>): string {
  if (item.hidden) return `${item.name}, hidden while a chat controls this browser`
  const base = item.title || item.name
  return item.badge?.text ? `${base} (${item.badge.text})` : base
}
