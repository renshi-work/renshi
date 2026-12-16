import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { usePanelRef } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { focusList, focusListPlace, workspaceOf } from './focus-list'
import { useElementWidth } from '@/hooks/use-element-width'
import { cn } from '@/lib/utils'
import { PREFS, readPref, writePref } from '@/lib/prefs'

/** Below this width the rail cannot sit next to the item: the list fills the tab and an item opens over it. */
const STACKED_BELOW = 500
/** From this width the rail takes its full default width. */
const ROOMY_FROM = 680
/** How narrow the rail and the item may be dragged. */
const RAIL_MIN = 180
const DETAIL_MIN = 260

/**
 * The rail's width once the user dragged it, in pixels, shared by every list tab (the wider rail
 * of a list with its own toolbar is remembered apart).
 */
const railKey = (wide: boolean) => (wide ? PREFS.listRailWide : PREFS.listRail)

function readRail(wide: boolean): number | null {
  return readPref(railKey(wide), (raw) => (Number(raw) >= RAIL_MIN ? Number(raw) : null), null)
}

function rememberRail(wide: boolean, px: number | null) {
  writePref(railKey(wide), px === null ? null : String(Math.round(px)))
}

/**
 * The shell of every workspace list tab (Artifacts, Captures, Downloads, Test Cases, Test Results):
 * the items in a rail on the left, the selected one in full on the right. The rail's edge drags
 * (double-click puts back the default width); only when the workspace is too narrow for both does
 * the list fill the tab, an item opening over it with a way back (the list stays mounted
 * underneath, so it is found as it was). The first item is shown until one is picked, unless a
 * `placeholder` says to wait for a pick. `listHidden` sets the rail aside, mounted (its scroll and open folders
 * survive, and the item is not mounted again); a narrow workspace still shows the list.
 */
export function ListDetail<T extends { id: string }>({
  items,
  selected,
  onSelect,
  wide = false,
  header,
  footer,
  error,
  placeholder,
  listHidden = false,
  renderRow,
  renderList,
  renderDetail
}: {
  /** In list order. */
  items: T[]
  selected: string | null
  onSelect: (id: string | null) => void
  /** A wider rail, for a list with its own toolbar. */
  wide?: boolean
  /** Above the list (search, filters). */
  header?: ReactNode
  /** Below the list (what acts on a selection). */
  footer?: ReactNode
  /** Shown under the list. */
  error?: string
  /** Shown on the right while nothing is picked, instead of the first item. */
  placeholder?: ReactNode
  /** The user hid the list: the item alone (its header brings the list back). */
  listHidden?: boolean
  /** One row of the scrolling list. */
  renderRow?: (item: T, row: { active: boolean; stacked: boolean; onSelect: () => void }) => ReactNode
  /** The whole list area, for a list that is not flat rows (a tree); replaces `renderRow`. */
  renderList?: (list: { activeId: string | null; stacked: boolean }) => ReactNode
  /** `onBack` is set when the list is hidden behind the item. */
  renderDetail: (item: T, detail: { onBack?: () => void }) => ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const width = useElementWidth(root)
  const rail = usePanelRef()
  const railPx = useRef(0)
  // 0 is "not measured yet": keep the rail until we know.
  const stacked = width > 0 && width < STACKED_BELOW
  const roomy = width === 0 || width >= ROOMY_FROM
  const defaultRail = wide ? (roomy ? 288 : 240) : roomy ? 240 : 208
  // Hidden with the keyboard in it: that goes to the button that brings the list back.
  const railElement = useRef<HTMLDivElement>(null)
  const wasHidden = useRef(listHidden)
  useEffect(() => {
    if (listHidden && !wasHidden.current) {
      requestAnimationFrame(() => {
        const { activeElement } = document
        if (activeElement === document.body || railElement.current?.contains(activeElement)) focusListPlace(root.current)
      })
    }
    wasHidden.current = listHidden
  }, [listHidden])
  const picked = items.find((item) => item.id === selected)
  const current = picked ?? (stacked || placeholder ? undefined : items[0])
  const covered = stacked && !!current
  const activeId = !stacked && current ? current.id : null
  const errorLine = error && <p className="border-t px-3 py-2 text-xs wrap-break-word text-destructive">{error}</p>

  const list = (
    <>
      {header}
      {renderList
        ? renderList({ activeId, stacked })
        : renderRow && (
            <ScrollArea className="min-h-0 flex-1">
              {/* ScrollArea lays its content out as a table, which grows to the longest title; with no
                  intrinsic width of its own the list takes the rail's, so titles truncate. */}
              <div className="flex flex-col gap-0.5 p-1.5 contain-inline-size">
                {items.map((item) => renderRow(item, { active: item.id === activeId, stacked, onSelect: () => onSelect(item.id) }))}
              </div>
            </ScrollArea>
          )}
      {errorLine}
      {footer}
    </>
  )

  return (
    <div ref={root} className="relative flex min-h-0 min-w-0 flex-1">
      {stacked ? (
        <>
          <div inert={covered} className={cn('flex min-w-0 flex-1 flex-col', covered && 'invisible')}>
            {list}
          </div>
          {covered && current && <div className="absolute inset-0 flex bg-background">{renderDetail(current, {
                onBack: () => {
                  const workspace = workspaceOf()
                  onSelect(null)
                  focusList(workspace, current.id)
                }
              })}</div>}
        </>
      ) : (
        <ResizablePanelGroup
          orientation="horizontal"
          // A hidden list leaves the row's flow (the library sets the panels' display inline), the layout untouched: 0 px
          // wide, or the library, which adds the panels' widths up, would share the row out again.
          className="min-w-0 flex-1 *:data-list-aside:invisible *:data-list-aside:absolute *:data-list-aside:right-full *:data-list-aside:left-0"
          onLayoutChanged={(_, info) => {
            // Only a drag of the edge is remembered, not the squeeze from a narrower workspace.
            if (info.isUserInteraction && railPx.current) rememberRail(wide, railPx.current)
          }}
        >
          <ResizablePanel
            id="list"
            panelRef={rail}
            elementRef={railElement}
            defaultSize={readRail(wide) ?? defaultRail}
            minSize={RAIL_MIN}
            groupResizeBehavior="preserve-pixel-size"
            className="flex min-w-0 flex-col"
            data-list-aside={listHidden || undefined}
            onResize={(size) => {
              if (!listHidden) railPx.current = size.inPixels
            }}
          >
            {list}
          </ResizablePanel>
          <ResizableHandle
            aria-label="Resize the list"
            className={cn(listHidden && 'invisible absolute')}
            onDoubleClick={() => {
              rememberRail(wide, null)
              rail.current?.resize(defaultRail)
            }}
          />
          <ResizablePanel id="item" minSize={DETAIL_MIN} className={cn('flex min-w-0', listHidden && 'flex-col')}>
            {current ? renderDetail(current, {}) : placeholder}
            {listHidden && errorLine}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  )
}
