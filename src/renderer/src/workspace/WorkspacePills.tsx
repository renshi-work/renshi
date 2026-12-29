import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GlobeIcon, PanelRightIcon, PlusIcon, Settings2Icon, SquareTerminalIcon, XIcon } from 'lucide-react'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import type { ChatMeta } from '../../../shared/core/sessions'
import { WORKSPACE_TAB_LABELS } from '../../../shared/core/workspace-tabs'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { PopoverAnchor } from '@renshi/design/components/popover'
import { BrowserNameField, NewBrowserItems, NewIdentityPopover, useNewIdentityNaming, type WorkspaceBrowsers } from '../../../features/browsers/renderer'
import { ChatBadge } from '@/chat/ChatBadge'
import { useReorderDrag } from '@/hooks/use-reorder-drag'
import { pillKeyMove } from '@/lib/pill-keys'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { WORKSPACE_PILL_DRAG_TYPE } from '@/lib/workspace'
import { AllTabsMenu, type TabFace } from '@/workspace/AllTabsMenu'
import { LaunchItemIcon, launchItemKey, launchItemKeys, launchItemLabel, type WorkspaceLaunchItem } from '@/workspace/launch-item'
import { SiteViewMenuItem } from '@/workspace/SiteViewMenuItem'
import { launchFooter, pillTarget, type PillKey, type PillsAction, type PillsState } from '@/workspace/pills'
import { useRowOverflow } from '@/workspace/row-overflow'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import { WORKSPACE_TAB_ICONS } from '@/workspace/tabs'

/** The All tabs button's width (`icon-sm`): what the tabs get back when it goes. */
const ALL_TABS_WIDTH = 28

/** Keeps a tab whole in the row, clear of its faded sides (the row's `scroll-px`). */
const bringIntoView = (pill: Element | null | undefined) => pill?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

/**
 * What the session's workspace has open, as tabs on the session bar (`workspace/CLAUDE.md`; "pills" in the code), in the
 * order they were opened or dragged to: browsers (the globe, the driving chat's badge when chats share browsers), tabs
 * (icon and label, Changes its count) and the Terminal. They look like the chats' pills; while the workspace is hidden
 * none is selected. A `tablist`: ←/→ (Home/End) move the focus, ↵ or Space shows, Delete closes, F2 renames a browser or
 * a view. A press shows a pill (the shown one stays), × closes a pill (a browser: closes it, asked first while an agent
 * acts in it). The row scrolls sideways, fading on the sides that have more; after it, outside the scroller, All tabs
 * while it overflows (`AllTabsMenu`) and the +, the launcher's list as a menu (with Run; on a draft its greyed rows reached
 * by the keyboard but opening nothing, and why at its foot). The toggle that hides or
 * shows the workspace (`WorkspaceToggle`) goes to `toggleSlot`, at the bar's far right. Nothing while the workspace is
 * hidden with no pills.
 */
export function WorkspacePills({
  pills,
  dispatch,
  browsers,
  chatBadges,
  views,
  items,
  runScript,
  changes,
  onLaunch,
  onCloseTab,
  onCloseTerminal,
  toggleSlot
}: {
  pills: PillsState
  dispatch: (action: PillsAction) => void
  browsers: WorkspaceBrowsers<ChatMeta>
  /** Several chats drive browsers: a browser pill carries its driver's badge. */
  chatBadges: boolean
  /** The tabs features add: the apps' views the session can show, the apps' pages open in it. */
  views: DynamicWorkspaceTab[]
  /** The + menu's rows (`launchItems` with Run; on a draft, greyed ones among them). */
  items: WorkspaceLaunchItem[]
  /** The project's run command (Run's label). */
  runScript?: string
  /** The count of uncommitted files, after the Changes pill's label (none at 0). */
  changes: number
  /** A row of the + menu picked (New browser has its submenu). */
  onLaunch: (item: WorkspaceLaunchItem) => void
  /** × on a fixed tab's pill: closes it, once the tab says it may (`WorkspaceTabEntry.mayClose`). */
  onCloseTab: (tab: WorkspaceTab) => void
  /** × on the Terminal pill: closes every shell (asked first while something runs). */
  onCloseTerminal: () => void
  /** Where the toggle goes: the end of the session bar. */
  toggleSlot: HTMLElement | null
}) {
  const list = useRef<HTMLDivElement>(null)
  // The scroller the tabs are in, as an element: it comes with the first pill.
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  // The pill keyboard focus is on (or was on last), while focus is in the list; otherwise the shown one is the stop.
  const [focused, setFocused] = useState<PillKey | null>(null)
  const { order, shown, hidden } = pills
  const stop = focused && order.includes(focused) ? focused : (shown ?? order[0])
  // Hidden, the tabs share the bar with the chats and the button weighs in the sharing: no width is sure to come back.
  const overflow = useRowOverflow(row, hidden ? 0 : ALL_TABS_WIDTH)
  const { over, dragProps } = useReorderDrag<PillKey>(WORKSPACE_PILL_DRAG_TYPE, (key, target, side) => dispatch({ type: 'reorder', key, target, side }))
  const { naming, setNaming, onNewIdentity, onCloseAutoFocus } = useNewIdentityNaming()
  // Why the + menu's greyed rows are, said once at its foot; their rows point at it.
  const footer = launchFooter(items)
  const footerId = useId()

  const pillElement = (key: PillKey) => list.current?.querySelector<HTMLElement>(`[data-workspace-pill="${CSS.escape(key)}"]`)
  /** How a tab looks on its pill (`active`: the one shown) and in All tabs; null while nothing is known of it. */
  const faceOf = (key: PillKey, active = false): TabFace | null => {
    const target = pillTarget(key)
    switch (target.kind) {
      case 'tab': {
        const Icon = WORKSPACE_TAB_ICONS[target.tab]
        return { key, icon: <Icon />, label: WORKSPACE_TAB_LABELS[target.tab], count: target.tab === 'changes' ? changes : 0 }
      }
      case 'terminal':
        return { key, icon: <SquareTerminalIcon />, label: 'Terminal' }
      case 'app': {
        const view = views.find((v) => v.value === key)
        return view ? { key, icon: view.icon(active), label: view.name } : null
      }
      case 'browser': {
        const browser = browsers.list.find((b) => b.id === target.id)
        if (!browser) return null
        return { key, icon: <GlobeIcon />, badge: chatBadges && browser.driver && <ChatBadge slot={browser.driver.slot} />, label: browser.label }
      }
    }
  }
  if (hidden && !order.length) return null
  return (
    <>
      <div
        ref={setRow}
        className={cn(
          // 3 px at each end: the drop mark's, beside the first and the last tab.
          '-mx-0.75 scrollbar-none min-w-0 scroll-px-6 overflow-x-auto px-0.75 app-no-drag',
          overflow.before && 'mask-l-from-[calc(100%-24px)]',
          overflow.after && 'mask-r-from-[calc(100%-24px)]'
        )}
      >
        <div
          ref={list}
          role="tablist"
          aria-label="Workspace"
          className="flex w-max gap-1"
          onFocus={(e) => {
            const key = (e.target as HTMLElement).dataset.workspacePill
            if (key) setFocused(key as PillKey)
          }}
          onBlur={(e) => {
            if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setFocused(null)
          }}
          onKeyDown={(e) => {
            const index = stop ? order.indexOf(stop) : -1
            const onPill = !!(e.target as HTMLElement).dataset.workspacePill
            const next = pillKeyMove({ onPill, handled: e.defaultPrevented }, index, e.key, order.length)
            if (next === null) return
            e.preventDefault()
            const pill = pillElement(order[next])
            pill?.focus({ preventScroll: true })
            bringIntoView(pill)
          }}
        >
          {order.map((key) => {
            const active = key === shown && !hidden
            const face = faceOf(key, active)
            if (!face) return null
            const target = pillTarget(key)
            const pill = {
              face,
              active,
              row,
              tabStop: key === stop,
              drop: over?.item === key ? over.side : undefined,
              dragProps: dragProps(key),
              onShow: () => dispatch({ type: 'show', key })
            }
            if (target.kind === 'tab') {
              return (
                <Pill key={key} {...pill} name={face.label} description={face.count ? `${face.label}, ${face.count}` : undefined} onClose={() => onCloseTab(target.tab)} />
              )
            }
            if (target.kind === 'terminal') return <Pill key={key} {...pill} name={face.label} onClose={onCloseTerminal} />
            if (target.kind === 'app') {
              const view = views.find((v) => v.value === key)!
              return (
                <Pill
                  key={key}
                  {...pill}
                  name={view.name}
                  onClose={() => {
                    dispatch({ type: 'close', key })
                    view.onClosed?.()
                  }}
                  onRename={view.rename}
                  menu={view.menu()}
                >
                  {view.label()}
                </Pill>
              )
            }
            const browser = browsers.list.find((b) => b.id === target.id)!
            const renaming = browsers.renaming === browser.id
            const identity = browser.kind === 'identity' ? browser.meta.identity : undefined
            return (
              <Pill
                key={key}
                {...pill}
                name={browser.name}
                description={`${browser.name}, ${browser.driver ? `driven by chat ${browser.driver.slot}` : 'yours'}`}
                onClose={() => browsers.requestClose(browser)}
                onRename={() => browsers.startRename(browser)}
                menuCloses
                menu={
                  <>
                    {browsers.menu(browser, 'context')}
                    {identity && (
                      <>
                        <ContextMenuSeparator />
                        <ContextMenuGroup>
                          <ContextMenuItem onSelect={() => browsers.identitySettings(identity)}>
                            <Settings2Icon />
                            Identity settings…
                          </ContextMenuItem>
                        </ContextMenuGroup>
                      </>
                    )}
                  </>
                }
              >
                <span className={cn('max-w-32 truncate', renaming && 'invisible min-w-24')}>{browser.label}</span>
                {renaming && (
                  <span className="absolute inset-y-0 right-0 -left-0.5 flex *:w-full *:px-0.5">
                    <BrowserNameField
                      label={browser.label}
                      givenName={browser.meta.name}
                      onDone={(name) => {
                        browsers.stopRename()
                        if (name !== null) browsers.rename(browser, name)
                      }}
                    />
                  </span>
                )}
              </Pill>
            )
          })}
        </div>
      </div>
      <div className="ml-1 flex shrink-0 items-center">
        {overflow.overflows && (
          <AllTabsMenu
            tabs={order.flatMap((key) => faceOf(key) ?? [])}
            shown={hidden ? null : shown}
            onPick={(key) => {
              dispatch({ type: 'show', key })
              // The one already shown may be scrolled out of view.
              bringIntoView(pillElement(key))
            }}
            onFocusLost={() => stop && pillElement(stop)?.focus({ preventScroll: true })}
          />
        )}
        <NewIdentityPopover project={browsers.project} open={naming} onOpenChange={setNaming} onOpen={browsers.openNew} onIdentityPage={browsers.identitySettings}>
          <DropdownMenu>
            <PopoverAnchor asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="quiet"
                  size="icon-sm"
                  className="shrink-0 app-no-drag"
                  aria-label="Open in the workspace"
                >
                  <PlusIcon className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </PopoverAnchor>
            {/* After "New identity…" (in the submenu: picking closes the whole menu), the menu closed opens the name field. */}
            <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={onCloseAutoFocus}>
              {menuGroups(items).map((group, i) => (
                <DropdownMenuGroup key={i}>
                  {i > 0 && <DropdownMenuSeparator />}
                  {group.map((item) => {
                    const label = launchItemLabel(item, runScript)
                    if (item.kind === 'site-view') {
                      return (
                        <SiteViewMenuItem
                          key={launchItemKey(item)}
                          item={item}
                          onLaunch={onLaunch}
                          onRename={browsers.renameView}
                          // Removed from here, the row of the browser on screen offers it back.
                          onRemove={(view) => browsers.removeView(view, !hidden)}
                        />
                      )
                    }
                    if (item.kind === 'new-browser') {
                      return (
                        <DropdownMenuSub key={label}>
                          <DropdownMenuSubTrigger>
                            <LaunchItemIcon item={item} />
                            {label}
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent className="w-52">
                            <NewBrowserItems project={browsers.project} browsers={browsers.list} onOpen={browsers.openNew} onNewIdentity={onNewIdentity} />
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )
                    }
                    const keys = launchItemKeys(item)
                    // Greyed, not Radix's `disabled`: the arrows still reach it, and it says it is unavailable.
                    return (
                      <DropdownMenuItem
                        key={launchItemKey(item)}
                        aria-disabled={item.disabled ? true : undefined}
                        aria-describedby={item.disabled ? footerId : undefined}
                        data-disabled={item.disabled ? '' : undefined}
                        onSelect={(e) => (item.disabled ? e.preventDefault() : onLaunch(item))}
                      >
                        <LaunchItemIcon item={item} />
                        <span className="truncate">{label}</span>
                        {keys && !item.disabled && <DropdownMenuShortcut>{shortcutLabel(keys)}</DropdownMenuShortcut>}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuGroup>
              ))}
              {footer.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <div id={footerId} className="flex flex-col gap-0.5 px-1.5 py-1 text-xs text-muted-foreground">
                    {footer.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </NewIdentityPopover>
      </div>
      {toggleSlot && createPortal(<WorkspaceToggle shown={!hidden} onToggle={() => dispatch(hidden ? { type: 'show' } : { type: 'hide' })} />, toggleSlot)}
    </>
  )
}

/** Hides or shows the workspace (as the user: what the agent opens next keeps its pill without showing it). */
function WorkspaceToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" className="shrink-0 app-no-drag" aria-label={shown ? 'Hide the workspace' : 'Show the workspace'} onClick={onToggle}>
      <PanelRightIcon className="size-3.5" />
    </Button>
  )
}

/** The + menu's sections: New browser, the tabs with the apps' views and the site views among them, Terminal and Run. */
function menuGroups(items: WorkspaceLaunchItem[]): WorkspaceLaunchItem[][] {
  const section = (item: WorkspaceLaunchItem) =>
    item.kind === 'terminal' || item.kind === 'run' ? 'shell' : item.kind === 'app' || item.kind === 'site-view' ? 'tab' : item.kind
  const groups: WorkspaceLaunchItem[][] = []
  items.forEach((item, i) => {
    if (i > 0 && section(item) === section(items[i - 1])) groups.at(-1)!.push(item)
    else groups.push([item])
  })
  return groups
}

/**
 * One pill, in the chats' pill style (`ChatTab`). Each keeps a place for its × after its label, so none changes width:
 * the × shows there on the active pill, and on another under the pointer. A middle click, Delete and the right-click menu
 * (`menu`, then Close) close it too. Renaming, the field lies over the label and that place. Dragged to reorder.
 */
function Pill({
  face,
  name,
  description,
  active,
  row,
  tabStop,
  drop,
  dragProps,
  onShow,
  onClose,
  onRename,
  menu,
  menuCloses = false,
  children
}: {
  /** Its icon, badge, label and count. */
  face: TabFace
  /** What it is called ("Changes", the browser's name): its × says "Close ‹name›". */
  name: string
  /** Its accessible name when it says more than `name` (a browser: whose it is; Changes: its count). */
  description?: string
  active: boolean
  /** The scroller it is in. */
  row: HTMLElement | null
  tabStop: boolean
  /** Where a dragged pill would land. */
  drop?: 'before' | 'after'
  dragProps: ReturnType<ReturnType<typeof useReorderDrag<PillKey>>['dragProps']>
  onShow: () => void
  onClose: () => void
  onRename?: () => void
  menu?: ReactNode
  /** `menu` has its own Close (a browser's). */
  menuCloses?: boolean
  /** Its label, when not just `face`'s: a name with the field renaming it over it (`absolute`). */
  children?: ReactNode
}) {
  const pill = useRef<HTMLDivElement>(null)
  // Shown, the pill comes into view, and again as the row changes width. As it gets wider itself (a page's title) it stays
  // in view only if it was: the user may have scrolled away from it.
  useEffect(() => {
    const el = pill.current
    if (!active || !el || !row) return
    let width = el.offsetWidth
    const observer = new ResizeObserver((entries) => {
      const { left } = el.getBoundingClientRect()
      const view = row.getBoundingClientRect()
      const wasInView = left >= view.left && left + width <= view.right
      width = el.offsetWidth
      if (wasInView || entries.some((e) => e.target === row)) bringIntoView(el)
    })
    observer.observe(row)
    observer.observe(el)
    return () => observer.disconnect()
  }, [active, row])
  const body = (
    <div
      ref={pill}
      role="tab"
      tabIndex={tabStop ? 0 : -1}
      aria-selected={active}
      aria-label={description ?? name}
      data-workspace-pill={face.key}
      {...dragProps}
      className={cn(
        'group/workspace-pill relative flex h-7 shrink-0 animate-in cursor-default items-center gap-1.5 rounded-md pr-1 pl-2 text-xs font-medium outline-none select-none fade-in focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:animate-none [&_svg:not([class*=size-])]:size-3.5',
        active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
      )}
      // Not the second click of a double-click (which renames).
      onClick={(e) => {
        if (e.detail < 2) onShow()
      }}
      onDoubleClick={() => onRename?.()}
      // Middle click closes, as browser tabs do.
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault()
      }}
      onAuxClick={(e) => {
        if (e.button === 1) onClose()
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onShow()
        } else if (e.key === 'Delete') {
          e.preventDefault()
          onClose()
        } else if (e.key === 'F2' && onRename) {
          e.preventDefault()
          onRename()
        }
      }}
    >
      {face.icon}
      {face.badge}
      <span className="relative flex h-5 min-w-0 items-center gap-1.5">
        {children ?? <span className="truncate">{face.label}</span>}
        {!!face.count && <span className="text-muted-foreground-strong tabular-nums">{face.count}</span>}
        <Button
          // Not `ghost`, whose hover in the dark theme hardly shows on the pill's own fill.
          variant="sidebar"
          size="icon-2xs"
          // Delete closes from the keyboard: the × is not a stop of its own in the tablist.
          tabIndex={-1}
          className={cn(
            // Hidden, it takes no press; at once, where the button's transition would keep it a moment.
            '-ml-0.5 transition-none group-has-[input]/workspace-pill:invisible',
            !active && 'invisible group-hover/workspace-pill:visible'
          )}
          aria-label={`Close ${name}`}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <XIcon className="size-3" />
        </Button>
      </span>
      {drop && <span aria-hidden className={cn('absolute inset-y-1.5 w-0.5 rounded-full bg-primary', drop === 'before' ? '-left-0.75' : '-right-0.75')} />}
    </div>
  )
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{body}</ContextMenuTrigger>
      <ContextMenuContent className={cn(menu && 'w-56')}>
        {menu}
        {!menuCloses && (
          <>
            {menu && <ContextMenuSeparator />}
            <ContextMenuItem onSelect={onClose}>
              <XIcon />
              Close
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
