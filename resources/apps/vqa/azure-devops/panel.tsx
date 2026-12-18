import { createContext, useContext, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { cn } from '@renshi/ui'
import { useStored } from '@renshi/app'
import type { ItemLinkState } from './parts'

/**
 * A work item opens from a list in one of two ways: beside it, in the side panel (the view's path says which one,
 * `?item=123`, so another click in the list shows another), or as its own page (`/items/123`). The user picks the way a
 * click opens (Display); ⌘-click (Ctrl+click off macOS) opens it the other way, and the row's menu offers both.
 */
export type OpenIn = 'panel' | 'page'
/** How a work item is asked to open: the user's way, one of them, or the way the user did not pick. */
export type How = OpenIn | 'other'

/** The way a click opens a work item: the installation's, the side panel until the user picks. */
export const useOpenIn = () => useStored<OpenIn>('open-in', 'panel')

/** A click with ⌘ (Ctrl off macOS) held opens the other way. */
export const howOf = (e?: { metaKey: boolean; ctrlKey: boolean }): How | undefined => (e && (e.metaKey || e.ctrlKey) ? 'other' : undefined)
export const OTHER_CLICK = /Mac/.test(navigator.userAgent) ? '⌘-click' : 'Ctrl+click'

type List = NonNullable<ItemLinkState>['list']

/** A view's side panel: the work item it shows, and the list it was opened from (previous / next). */
export interface Panel {
  id?: number
  list?: List
  show: (id: number, list?: List) => void
  close: () => void
}

/** Given on a view's page only: elsewhere work items open as pages. */
export const PanelContext = createContext<Panel | null>(null)
export const usePanel = () => useContext(PanelContext)

/** The work item a view's path shows in its panel. */
const panelItem = (search: string) => {
  const id = Number(new URLSearchParams(search).get('item'))
  return Number.isInteger(id) && id > 0 ? id : undefined
}

/**
 * A query string (`?q=login`), or a path with one, with the panel's work item, or (none) without it: what else it says
 * stays as written.
 */
export function withItem(path: string, id?: number): string {
  const at = path.indexOf('?')
  const parts = (at < 0 ? '' : path.slice(at + 1)).split('&').filter((p) => p && !p.startsWith('item='))
  if (id !== undefined) parts.push(`item=${id}`)
  return (at < 0 ? path : path.slice(0, at)) + (parts.length ? `?${parts.join('&')}` : '')
}

/** The panel of the view on screen. Showing another work item, or none, replaces the page: no Back step per click. */
export function usePanelState(): Panel {
  const { search, state } = useLocation()
  const navigate = useNavigate()
  const list = (state as ItemLinkState)?.list
  return {
    id: panelItem(search),
    list,
    show: (id, next = list) => void navigate({ search: withItem(search, id) }, { replace: true, state: (next ? { list: next } : null) satisfies ItemLinkState }),
    close: () => void navigate({ search: withItem(search) }, { replace: true, state: null })
  }
}

/** Narrower than this, the panel or the list would not be read: each keeps at least as much. */
const MIN_PANEL = 360
const MIN_LIST = 280

/** How wide the panel is beside a list in `room` (what the user dragged it to, kept for every view), and its limits. */
export function usePanelWidth(room: number) {
  const [kept, keep] = useStored<number | null>('panel-width', null)
  const clamp = (w: number) => Math.round(Math.max(MIN_PANEL, Math.min(w, room - MIN_LIST)))
  return [clamp(kept ?? room * DEFAULT_SHARE), keep, clamp] as const
}
const DEFAULT_SHARE = 0.45

/**
 * The panel at the right of the list, as wide as the user dragged its edge (a double-click on it goes back to the
 * first width), or over the whole list when there is no room for both (`over`). `room`: the width they share.
 */
export function SidePanel({ room, over, children }: { room: number; over: boolean; children: ReactNode }) {
  const [kept, keep, clamp] = usePanelWidth(room)
  const [dragged, setDragged] = useState<number>()
  const width = clamp(dragged ?? kept)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const right = e.currentTarget.parentElement!.getBoundingClientRect().right
    setDragged(clamp(right - e.clientX))
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    e.currentTarget.releasePointerCapture(e.pointerId)
    if (dragged !== undefined) keep(dragged)
    setDragged(undefined)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === 'ArrowLeft' ? 32 : e.key === 'ArrowRight' ? -32 : 0
    if (!by) return
    e.preventDefault()
    keep(clamp(width + by))
  }

  if (over) return <div className="absolute inset-0 z-10 flex min-w-0 flex-col bg-background">{children}</div>
  return (
    <div className="relative flex shrink-0 flex-col border-l bg-background" style={{ width }}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the panel"
        aria-valuemin={MIN_PANEL}
        aria-valuemax={room - MIN_LIST}
        aria-valuenow={width}
        tabIndex={0}
        className={cn('absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize outline-none hover:bg-ring/30 focus-visible:bg-ring/50', dragged !== undefined && 'bg-ring/50')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => keep(clamp(room * DEFAULT_SHARE))}
        onKeyDown={onKeyDown}
      />
      {children}
    </div>
  )
}
