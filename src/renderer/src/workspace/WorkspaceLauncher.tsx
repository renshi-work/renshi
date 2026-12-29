import { Fragment, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronsLeftIcon, ChevronsRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { NewBrowserMenu, SiteViewMenuItems, SiteViewNameField, type WorkspaceBrowsers } from '../../../features/browsers/renderer'
import { launcherKeyStep } from '@/lib/pill-keys'
import { cn } from '@/lib/utils'
import { launchFooter } from '@/workspace/pills'
import { LaunchItemIcon, launchItemKey, launchItemLabel, type WorkspaceLaunchItem } from '@/workspace/launch-item'

/**
 * What the workspace can show, while it has nothing open (`workspace/CLAUDE.md`): a card at the right of the chat
 * pane, under the bar. A list with names under a "Workspace" title, or a rail of icons named in their tooltips; the
 * chevron at its top switches (`names`). ↑/↓ move between the rows, ↵ opens; New browser opens its menu (identities, Private, New identity…).
 * A site view's row has a right-click menu (Rename, Copy address, Remove view); F2 renames it too, in place in the list,
 * in a small field beside the rail. On the new session page a row that waits for the first message is greyed: still
 * reached by the keyboard, announced as unavailable, opening nothing; the list says why once at its foot (`launchFooter`),
 * the rail only to a screen reader.
 */
export function WorkspaceLauncher({
  items,
  names,
  onNames,
  browsers,
  onLaunch
}: {
  /** `launchItems`, without Run: the tabs offered (on a draft, greyed ones among them). */
  items: WorkspaceLaunchItem[]
  /** A list with names (else a rail of icons). */
  names: boolean
  onNames: (names: boolean) => void
  browsers: Pick<WorkspaceBrowsers, 'project' | 'list' | 'openNew' | 'renameView' | 'removeView' | 'identitySettings'>
  onLaunch: (item: WorkspaceLaunchItem) => void
}) {
  const card = useRef<HTMLDivElement>(null)
  // Roving focus: the row focused last is the one Tab reaches.
  const [kept, setStop] = useState(0)
  // The list can get shorter (a tab becomes absent): the keyboard stop stays on a row.
  const stop = Math.min(kept, items.length - 1)
  // The site view whose name is edited (its id); the right-click menu's closing must not take the focus from the field.
  const [renaming, setRenaming] = useState<string | null>(null)
  const renameNext = useRef(false)
  // Why the greyed rows are, said once; their rows point at it.
  const footer = launchFooter(items)
  const footerId = useId()
  const rowClass = cn(
    'flex h-8 shrink-0 items-center rounded-md text-sm text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent data-disabled:opacity-50 data-disabled:hover:bg-transparent data-disabled:hover:text-muted-foreground [&_svg:not([class*=size-])]:size-4',
    names ? 'w-full gap-2 px-2' : 'size-8 justify-center'
  )

  return (
    <div
      ref={card}
      data-slot="workspace-launcher"
      className={cn('absolute top-3 right-2 z-10 flex flex-col gap-0.5 rounded-xl border bg-card p-1 shadow-xs', names ? 'w-44' : 'w-10 items-center')}
    >
      <div className={cn('flex items-center', names && 'justify-between pl-2')}>
        {names && <span className="text-xs font-medium text-muted-foreground">Workspace</span>}
        <Button
          variant="quiet"
          size="icon-xs"
          aria-label={names ? 'Hide names' : 'Show names'}
          onClick={() => onNames(!names)}
        >
          {names ? <ChevronsRightIcon /> : <ChevronsLeftIcon />}
        </Button>
      </div>
      <div
        role="toolbar"
        aria-label="Open in the workspace"
        aria-orientation="vertical"
        className={cn('flex flex-col gap-0.5', !names && 'items-center')}
        onKeyDown={(e) => {
          // Only a key a row itself had: one from the New browser menu (portalled, React still bubbles it here) stays there.
          const onRow = (e.target as HTMLElement).hasAttribute('data-launch-row')
          const step = launcherKeyStep({ onRow, handled: e.defaultPrevented }, e.key)
          if (!step) return
          e.preventDefault()
          const next = (stop + step + items.length) % items.length
          setStop(next)
          card.current?.querySelectorAll<HTMLElement>('[data-launch-row]')[next]?.focus()
        }}
      >
        {items.map((item, i) => {
          const label = launchItemLabel(item)
          const key = launchItemKey(item)
          const view = item.kind === 'site-view' ? item.view : null
          const editing = !!view && renaming === view.id
          const nameField = view && (
            <SiteViewNameField
              name={view.name}
              onDone={(name) => {
                setRenaming(null)
                if (name) browsers.renameView(view, name)
                setTimeout(() => card.current?.querySelectorAll<HTMLElement>('[data-launch-row]')[i]?.focus())
              }}
            />
          )
          // Renamed in place in the list: the field takes the label's place.
          if (editing && names) {
            return (
              <div key={key} className={cn(rowClass, 'text-foreground hover:bg-transparent')}>
                <LaunchItemIcon item={item} />
                {nameField}
              </div>
            )
          }
          let trigger: ReactNode = (
            <button
              type="button"
              data-launch-row
              tabIndex={i === stop ? 0 : -1}
              aria-label={names ? undefined : label}
              aria-disabled={item.disabled ? true : undefined}
              aria-describedby={item.disabled ? footerId : undefined}
              data-disabled={item.disabled ? '' : undefined}
              className={rowClass}
              onFocus={() => setStop(i)}
              onClick={item.kind === 'new-browser' || item.disabled ? undefined : () => onLaunch(item)}
              onKeyDown={
                view
                  ? (e) => {
                      if (e.key !== 'F2') return
                      e.preventDefault()
                      setRenaming(view.id)
                    }
                  : undefined
              }
            >
              <LaunchItemIcon item={item} />
              {names && <span className="truncate">{label}</span>}
            </button>
          )
          if (!names) trigger = <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          if (view && !names) trigger = <PopoverAnchor asChild>{trigger}</PopoverAnchor>
          if (view) {
            trigger = (
              <ContextMenu>
                <ContextMenuTrigger asChild>{trigger}</ContextMenuTrigger>
                <ContextMenuContent
                  className="w-48"
                  onCloseAutoFocus={(e) => {
                    if (!renameNext.current) return
                    renameNext.current = false
                    e.preventDefault()
                  }}
                >
                  <SiteViewMenuItems
                    view={view}
                    onRename={() => {
                      renameNext.current = true
                      setRenaming(view.id)
                    }}
                    // The workspace is hidden while the launcher shows: no browser row to offer it back.
                    onRemove={() => browsers.removeView(view, false)}
                  />
                </ContextMenuContent>
              </ContextMenu>
            )
          }
          // Renamed beside the rail: a small field next to the icon.
          if (view && !names) {
            trigger = (
              <Popover open={editing} onOpenChange={(open) => !open && setRenaming(null)}>
                {trigger}
                <PopoverContent side="left" padding="sm" className="w-48">
                  {editing && nameField}
                </PopoverContent>
              </Popover>
            )
          }
          if (item.kind === 'new-browser') {
            trigger = (
              <NewBrowserMenu project={browsers.project} browsers={browsers.list} onOpen={browsers.openNew} onIdentityPage={browsers.identitySettings} side="left">
                {trigger}
              </NewBrowserMenu>
            )
          }
          if (names) return <Fragment key={key}>{trigger}</Fragment>
          return (
            <Tooltip key={key}>
              {trigger}
              <TooltipContent side="left">{label}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>
      {footer.length > 0 && (
        <div id={footerId} className={cn('-mx-1 mt-0.5 -mb-1 flex flex-col gap-0.5 border-t px-3 py-2 text-xs text-muted-foreground', !names && 'sr-only')}>
          {footer.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </div>
  )
}
