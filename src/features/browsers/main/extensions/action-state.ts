import type { ContextMenuParams, MenuItem, WebContents } from 'electron'
import type { ExtensionId, ToolbarExtension } from '../../shared'

/**
 * The one file that reaches electron-chrome-extensions' private parts (pinned 4.10.0; `library-shape.test.ts` reads its
 * dist and fails when one of them moves): the toolbar's action state (`api.browserAction`: `getState`, `observers`,
 * `handleCRXRequest` for icons) and the page menu's items per extension (`api.contextMenus.menus`). The library shows
 * them only through its `<browser-action-list>` element, which a native page view cannot host.
 */

/** An action's values, the extension's own (`chrome.action.setBadgeText`…), for every tab or one. */
interface ActionValues {
  title?: string
  text?: string
  color?: string | number[]
  popup?: string
  iconModified?: number
}

interface LibraryAction extends ActionValues {
  id: ExtensionId
  tabs: Record<string, ActionValues>
}

/** What a library observer gets: the library calls `send('browserAction.update')` after any action changed. */
interface Observer {
  isDestroyed(): boolean
  send(channel: string): void
}

/** The library's private members used here. */
export interface LibraryPrivates {
  api: {
    browserAction: {
      getState(): { activeTabId?: number; actions: LibraryAction[] }
      handleCRXRequest(request: { url: string }): Response | Promise<Response>
      observers: Set<Observer>
    }
    contextMenus: { menus: Map<ExtensionId, unknown> }
  }
}

const privates = (library: object) => library as unknown as LibraryPrivates

/** The toolbar's icon size: 16 CSS px, at most 2× on a Retina screen. */
export const ACTION_ICON_PX = 32

/** A badge colour as CSS (the library keeps what the extension gave: a string or `[r, g, b, a]`). */
export function badgeColor(color: string | number[] | undefined): string | undefined {
  if (typeof color === 'string') return color || undefined
  if (Array.isArray(color) && color.length >= 3) {
    const [r, g, b, a = 255] = color
    return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`
  }
  return undefined
}

/** What the toolbar shows of one extension's action for a tab (`ToolbarExtension`'s `icon`, `badge`, `title`, `popup`). */
export type ActionView = Pick<ToolbarExtension, 'icon' | 'badge' | 'title' | 'popup'>

/**
 * One partition's actions as the toolbar shows them. Icons come as PNG through the library's `crx://extension-icon`
 * handler and are kept as data URLs per icon change (`iconModified`); `onChange` hears every action update and every
 * icon read.
 */
export class ActionState {
  private observer: Observer
  /** Data URLs by `<id>:<tab or *>:<iconModified>`; null when the library had none. */
  private icons = new Map<string, string | null>()
  /** The last icon read for each extension, shown while a newer one is read. */
  private lastIcon = new Map<ExtensionId, string>()
  private reading = new Set<string>()
  /** Counts `forget`s: an icon read before one is dropped. */
  private generation = 0
  private disposed = false

  constructor(
    private library: object,
    private onChange: () => void,
    private toDataUrl: (png: Uint8Array, max: number) => string | undefined
  ) {
    this.observer = { isDestroyed: () => this.disposed, send: () => this.onChange() }
    privates(library).api.browserAction.observers.add(this.observer)
  }

  /** The action of `id` for the tab `tabId` (null: no tab, the values for every tab). */
  view(id: ExtensionId, tabId: number | null): ActionView {
    const action = privates(this.library).api.browserAction.getState().actions.find((a) => a.id === id)
    if (!action) return { popup: false }
    const tab = tabId === null ? undefined : action.tabs[String(tabId)]
    const value = <K extends keyof ActionValues>(key: K): ActionValues[K] => tab?.[key] ?? action[key]
    const text = value('text')
    const color = badgeColor(value('color'))
    return {
      icon: this.icon(id, tab?.iconModified !== undefined ? tabId : null, tab?.iconModified ?? action.iconModified ?? 0),
      badge: text ? { text, ...(color && { color }) } : undefined,
      title: value('title'),
      popup: !!value('popup')
    }
  }

  /** The extension was loaded again or unloaded: its icons are read anew. */
  forget(id: ExtensionId) {
    for (const key of [...this.icons.keys()]) if (key.startsWith(`${id}:`)) this.icons.delete(key)
    this.lastIcon.delete(id)
    this.reading.clear()
    this.generation++
  }

  dispose() {
    this.disposed = true
    privates(this.library).api.browserAction.observers.delete(this.observer)
  }

  private icon(id: ExtensionId, tabId: number | null, modified: number): string | undefined {
    const key = `${id}:${tabId ?? '*'}:${modified}`
    const known = this.icons.get(key)
    if (known !== undefined) return known ?? this.lastIcon.get(id)
    if (!this.reading.has(key)) {
      this.reading.add(key)
      void this.read(id, tabId, key)
    }
    return this.lastIcon.get(id)
  }

  private async read(id: ExtensionId, tabId: number | null, key: string) {
    const generation = this.generation
    let icon: string | undefined
    try {
      const url = `crx://extension-icon/${id}/${ACTION_ICON_PX}/1${tabId === null ? '' : `?tabId=${tabId}`}`
      const response = await privates(this.library).api.browserAction.handleCRXRequest({ url })
      if (response.ok) icon = this.toDataUrl(new Uint8Array(await response.arrayBuffer()), ACTION_ICON_PX)
    } catch {
      icon = undefined
    }
    if (this.disposed || generation !== this.generation) return
    this.reading.delete(key)
    this.icons.set(key, icon ?? null)
    if (icon) this.lastIcon.set(id, icon)
    this.onChange()
  }
}

/**
 * The extensions' `chrome.contextMenus` items for a right-click in `wc`, leaving out those of `hidden` extensions (a
 * browser a chat controls): the library builds them for every extension, so its map is narrowed for the one call.
 */
export function contextMenuItems(
  library: { getContextMenuItems(wc: WebContents, params: ContextMenuParams): MenuItem[] },
  wc: WebContents,
  params: ContextMenuParams,
  hidden: ReadonlySet<ExtensionId>
): MenuItem[] {
  if (!hidden.size) return library.getContextMenuItems(wc, params)
  const api = privates(library).api.contextMenus
  const all = api.menus
  api.menus = new Map([...all].filter(([id]) => !hidden.has(id)))
  try {
    return library.getContextMenuItems(wc, params)
  } finally {
    api.menus = all
  }
}
