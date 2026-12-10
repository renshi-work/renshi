import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { BrowserNameField, NewBrowserItems, NewIdentityPopover, type WorkspaceBrowsers } from '../../../features/browsers/renderer'
import { ChatBadge } from '@/chat/ChatBadge'
import { useReorderDrag } from '@/hooks/use-reorder-drag'
import { pillKeyMove } from '@/lib/pill-keys'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { WORKSPACE_PILL_DRAG_TYPE } from '@/lib/workspace'
import { LaunchItemIcon, launchItemKeys, launchItemLabel, type WorkspaceLaunchItem } from '@/workspace/launch-item'
import { pillTarget, workspaceDot, type PillDot, type PillKey, type PillsAction, type PillsState, type TabDot } from '@/workspace/pills'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import { WORKSPACE_TAB_ICONS } from '@/workspace/tabs'

/**
 * What the session's workspace has open, as pills on the session bar (`workspace/CLAUDE.md`): browsers (the globe, the
 * agent's dot, the driving chat's badge when chats share browsers) and tabs (icon and label, Changes its count,
 * Artifacts a dot) and the Terminal (a dot while something runs in a shell), in the order they were opened or dragged to. A `tablist`: ←/→ (Home/End) move the focus, ↵ or
 * Space shows, Delete closes, F2 renames a browser or a view. A press shows a pill (the shown one stays), × closes a
 * pill (a browser: closes it, asked first while an agent acts in it). The + after them opens the launcher's list as a
 * menu (with Run); the row scrolls sideways, the + kept outside. At the end, the toggle that hides or shows the
 * workspace (`WorkspaceToggle`). Nothing while the workspace is hidden with no pills.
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
  tabDot,
  onLaunch,
  terminal,
  trailing
}: {
  pills: PillsState
  dispatch: (action: PillsAction) => void
  browsers: WorkspaceBrowsers<ChatMeta>
  /** Several chats drive browsers: a browser pill carries its driver's badge. */
  chatBadges: boolean
  /** The apps' views the session can show. */
  views: DynamicWorkspaceTab[]
  /** The + menu's rows (`launchItems` with Run). */
  items: WorkspaceLaunchItem[]
  /** The project's run command (Run's label). */
  runScript?: string
  /** The count of uncommitted files, after the Changes pill's label (none at 0). */
  changes: number
  /** A tab pill's dot after its label (also summed up by the toggle while the workspace is hidden). */
  tabDot: (tab: WorkspaceTab) => TabDot
  /** A row of the + menu picked (New browser has its submenu). */
  onLaunch: (item: WorkspaceLaunchItem) => void
  /** The Terminal pill: something runs in one of its shells; × closes them all (asked first while something runs). */
  terminal: { running: string[]; onClose: () => void }
  /** After the +: the shown tab's own control (the list layout of Artifacts and Uploads). */
  trailing?: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  // The pill keyboard focus is on (or was on last), while focus is in the list; otherwise the shown one is the stop.
  const [focused, setFocused] = useState<PillKey | null>(null)
  const { order, shown, hidden } = pills
  const stop = focused && order.includes(focused) ? focused : (shown ?? order[0])
  const { over, dragProps } = useReorderDrag<PillKey>(WORKSPACE_PILL_DRAG_TYPE, (key, target, side) => dispatch({ type: 'reorder', key, target, side }))
  const [naming, setNaming] = useState(false)

  /** A browser pill's dot: an approval waited for in it, or an agent acting in it. */
  const browserDot = (browser: WorkspaceBrowsers<ChatMeta>['list'][number]): PillDot =>
    browsers.isWaiting(browser) ? 'waiting' : browser.state?.agent ? 'working' : null
  /** A pill's dot, as the toggle sums them up: a browser's, a tab's (`tabDot`), the Terminal's while a shell runs something. */
  const pillDot = (key: PillKey): PillDot => {
    const target = pillTarget(key)
    if (target.kind === 'tab') return tabDot(target.tab)
    if (target.kind === 'terminal') return terminal.running.length ? 'running' : null
    if (target.kind === 'app') return null
    const browser = browsers.list.find((b) => b.id === target.id)
    return browser ? browserDot(browser) : null
  }
  const toggle = (
    <WorkspaceToggle
      shown={!hidden}
      dot={workspaceDot(pills, pillDot)}
      onToggle={() => dispatch(hidden ? { type: 'show' } : { type: 'hide' })}
    />
  )
  if (hidden && !order.length) return null
  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label="Workspace"
        className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto p-0.5 app-no-drag"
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
          list.current?.querySelector<HTMLElement>(`[data-workspace-pill="${CSS.escape(order[next])}"]`)?.focus()
        }}
      >
        {order.map((key) => {
          const target = pillTarget(key)
          const pill = {
            pillKey: key,
            active: key === shown && !hidden,
            tabStop: key === stop,
            drop: over?.item === key ? over.side : undefined,
            dragProps: dragProps(key),
            onShow: () => dispatch({ type: 'show', key })
          }
          if (target.kind === 'tab') {
            const Icon = WORKSPACE_TAB_ICONS[target.tab]
            const label = WORKSPACE_TAB_LABELS[target.tab]
            const dot = tabDot(target.tab)
            const count = target.tab === 'changes' ? changes : 0
            return (
              <Pill
                key={key}
                {...pill}
                name={label}
                description={dot ? `${label}, ${DOTS[dot].label}` : count ? `${label}, ${count}` : undefined}
                onClose={() => dispatch({ type: 'close', key })}
              >
                <Icon />
                <span className="truncate">{label}</span>
                {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
                {dot && <Dot dot={dot} />}
              </Pill>
            )
          }
          if (target.kind === 'terminal') {
            return (
              <Pill
                key={key}
                {...pill}
                name="Terminal"
                description={terminal.running.length ? `Terminal, ${terminal.running.join(', ')} running` : undefined}
                onClose={terminal.onClose}
              >
                <SquareTerminalIcon />
                <span className="truncate">Terminal</span>
                {terminal.running.length > 0 && <Dot dot="running" />}
              </Pill>
            )
          }
          if (target.kind === 'app') {
            const view = views.find((v) => v.value === key)
            if (!view) return null
            return (
              <Pill key={key} {...pill} name={view.name} onClose={() => dispatch({ type: 'close', key })} onRename={view.rename} menu={view.menu()}>
                {view.icon(pill.active)}
                {view.label()}
              </Pill>
            )
          }
          const browser = browsers.list.find((b) => b.id === target.id)
          if (!browser) return null
          const renaming = browsers.renaming === browser.id
          const dot = browserDot(browser)
          const identity = browser.kind === 'identity' ? browser.meta.identity : undefined
          return (
            <Pill
              key={key}
              {...pill}
              name={browser.name}
              description={[browser.name, browser.driver ? `driven by chat ${browser.driver.slot}` : 'yours', dot === 'waiting' ? DOTS.waiting.label : dot && 'the agent is working']
                .filter(Boolean)
                .join(', ')}
              onClose={() => browsers.requestClose(browser)}
              onRename={() => browsers.startRename(browser)}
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
              <span className="relative flex">
                <GlobeIcon />
                {dot && <Dot dot={dot} className="absolute -top-0.5 -right-0.5" />}
              </span>
              {chatBadges && browser.driver && <ChatBadge slot={browser.driver.slot} />}
              {renaming ? (
                <BrowserNameField
                  label={browser.label}
                  givenName={browser.meta.name}
                  onDone={(name) => {
                    browsers.stopRename()
                    if (name !== null) browsers.rename(browser, name)
                  }}
                />
              ) : (
                <span className="max-w-32 truncate">{browser.label}</span>
              )}
            </Pill>
          )
        })}
      </div>
      <NewIdentityPopover project={browsers.project} open={naming} onOpenChange={setNaming} onOpen={browsers.openNew}>
        <DropdownMenu>
          <PopoverAnchor asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground app-no-drag" aria-label="Open in the workspace">
                <PlusIcon />
              </Button>
            </DropdownMenuTrigger>
          </PopoverAnchor>
          {/* Focus goes to the name field, not back to the +, when "New identity…" closes the menu. */}
          <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => naming && e.preventDefault()}>
            {menuGroups(items).map((group, i) => (
              <DropdownMenuGroup key={i}>
                {i > 0 && <DropdownMenuSeparator />}
                {group.map((item) => {
                  const label = launchItemLabel(item, runScript)
                  if (item.kind === 'new-browser') {
                    return (
                      <DropdownMenuSub key={label}>
                        <DropdownMenuSubTrigger>
                          <LaunchItemIcon item={item} />
                          {label}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-52">
                          <NewBrowserItems project={browsers.project} browsers={browsers.list} onOpen={browsers.openNew} onNewIdentity={() => setNaming(true)} />
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    )
                  }
                  const keys = launchItemKeys(item)
                  return (
                    <DropdownMenuItem key={label} onSelect={() => onLaunch(item)}>
                      <LaunchItemIcon item={item} />
                      <span className="truncate">{label}</span>
                      {keys && <DropdownMenuShortcut>{shortcutLabel(keys)}</DropdownMenuShortcut>}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </NewIdentityPopover>
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-1">
        {trailing}
        {toggle}
      </div>
    </>
  )
}

/** Each dot's colour (pulsing while something is at work) and what it says, on a pill and on the toggle. */
const DOTS: Record<NonNullable<PillDot>, { className: string; label: string }> = {
  waiting: { className: 'bg-warning', label: 'waiting for an approval' },
  working: { className: 'animate-pulse bg-agent', label: 'working' },
  new: { className: 'bg-info', label: 'something new' },
  running: { className: 'bg-success', label: 'something running in a shell' }
}

/** A pill's dot (`DOTS`); its words go in the pill's or the toggle's accessible name. */
function Dot({ dot, className }: { dot: NonNullable<PillDot>; className?: string }) {
  return <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOTS[dot].className, className)} />
}

/**
 * Hides or shows the workspace (as the user: what the agent opens next keeps its pill without showing it). While it is
 * hidden, a dot tells what its pills tell (`workspaceDot`): an approval waited for, something at work, something new,
 * a shell running something.
 */
function WorkspaceToggle({ shown, dot, onToggle }: { shown: boolean; dot: PillDot; onToggle: () => void }) {
  const label = shown ? 'Hide the workspace' : ['Show the workspace', dot && DOTS[dot].label].filter(Boolean).join(', ')
  return (
    <Button variant="ghost" size="icon-sm" className="relative shrink-0 app-no-drag" aria-label={label} onClick={onToggle}>
      <PanelRightIcon />
      {dot && <Dot dot={dot} className="absolute top-1 right-1" />}
    </Button>
  )
}

/** The + menu's sections: New browser, the tabs, the apps' views, Terminal and Run. */
function menuGroups(items: WorkspaceLaunchItem[]): WorkspaceLaunchItem[][] {
  const section = (item: WorkspaceLaunchItem) => (item.kind === 'terminal' || item.kind === 'run' ? 'shell' : item.kind)
  const groups: WorkspaceLaunchItem[][] = []
  items.forEach((item, i) => {
    if (i > 0 && section(item) === section(items[i - 1])) groups.at(-1)!.push(item)
    else groups.push([item])
  })
  return groups
}

/**
 * One pill: the chats' pill style (`ChatTab`), × on the shown one and on hover (middle-click closes too), dragged to
 * reorder. Right-click opens `menu` when given.
 */
function Pill({
  pillKey,
  name,
  description,
  active,
  tabStop,
  drop,
  dragProps,
  onShow,
  onClose,
  onRename,
  menu,
  children
}: {
  pillKey: PillKey
  /** What it is called ("Changes", the browser's name): its × says "Close ‹name›". */
  name: string
  /** Its accessible name when its content does not say it all (a browser: whose it is, what the agent does). */
  description?: string
  active: boolean
  tabStop: boolean
  /** Where a dragged pill would land. */
  drop?: 'before' | 'after'
  dragProps: ReturnType<ReturnType<typeof useReorderDrag<PillKey>>['dragProps']>
  onShow: () => void
  onClose: () => void
  onRename?: () => void
  menu?: ReactNode
  children: ReactNode
}) {
  const pill = useRef<HTMLDivElement>(null)
  // The shown pill stays in view when the row scrolls sideways.
  useEffect(() => {
    if (active) pill.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  const body = (
    <div
      ref={pill}
      role="tab"
      tabIndex={tabStop ? 0 : -1}
      aria-selected={active}
      aria-label={description}
      data-workspace-pill={pillKey}
      {...dragProps}
      className={cn(
        'group/pill relative flex h-7 shrink-0 animate-in cursor-default items-center gap-1.5 rounded-md pr-1 pl-2 text-xs font-medium outline-none select-none fade-in focus-visible:ring-2 focus-visible:ring-ring motion-reduce:animate-none [&_svg:not([class*=size-])]:size-3.5',
        active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60'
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
      {children}
      <Button
        variant="ghost"
        size="icon-xs"
        // Delete closes from the keyboard: the × is not a stop of its own in the tablist.
        tabIndex={-1}
        className={cn('size-5 text-muted-foreground', !active && 'opacity-0 group-hover/pill:opacity-100')}
        aria-label={`Close ${name}`}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onClose()
        }}
      >
        <XIcon />
      </Button>
      {drop && <span aria-hidden className={cn('absolute inset-y-1 w-0.5 rounded-full bg-primary', drop === 'before' ? '-left-0.5' : '-right-0.5')} />}
    </div>
  )
  if (!menu) return body
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{body}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">{menu}</ContextMenuContent>
    </ContextMenu>
  )
}
