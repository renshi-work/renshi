import { Fragment, useRef, useState, type ReactNode } from 'react'
import { ChevronsLeftIcon, ChevronsRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { NewBrowserMenu, type WorkspaceBrowsers } from '../../../features/browsers/renderer'
import { launcherKeyStep } from '@/lib/pill-keys'
import { cn } from '@/lib/utils'
import { LaunchItemIcon, launchItemLabel, type WorkspaceLaunchItem } from '@/workspace/launch-item'

/**
 * What the workspace can show, while it has nothing open (`workspace/CLAUDE.md`): a card at the right of the chat
 * pane, under the bar. A list with names under a "Workspace" title, or a rail of icons named in their tooltips; the
 * chevron at its top switches (`names`). ↑/↓ move between the rows, ↵ opens; New browser opens its menu (identities, Private, New identity…).
 */
export function WorkspaceLauncher({
  items,
  names,
  onNames,
  browsers,
  onLaunch
}: {
  /** `launchItems`, without Run: the tabs offered. */
  items: WorkspaceLaunchItem[]
  /** A list with names (else a rail of icons). */
  names: boolean
  onNames: (names: boolean) => void
  browsers: Pick<WorkspaceBrowsers, 'project' | 'list' | 'openNew'>
  onLaunch: (item: WorkspaceLaunchItem) => void
}) {
  const card = useRef<HTMLDivElement>(null)
  // Roving focus: the row focused last is the one Tab reaches.
  const [kept, setStop] = useState(0)
  // The list can get shorter (a tab becomes absent): the keyboard stop stays on a row.
  const stop = Math.min(kept, items.length - 1)
  const rowClass = cn(
    'flex h-8 shrink-0 items-center rounded-md text-sm text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent [&_svg:not([class*=size-])]:size-4',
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
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground"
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
          let trigger: ReactNode = (
            <button
              type="button"
              data-launch-row
              tabIndex={i === stop ? 0 : -1}
              aria-label={names ? undefined : label}
              className={rowClass}
              onFocus={() => setStop(i)}
              onClick={item.kind === 'new-browser' ? undefined : () => onLaunch(item)}
            >
              <LaunchItemIcon item={item} />
              {names && <span className="truncate">{label}</span>}
            </button>
          )
          if (!names) trigger = <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          if (item.kind === 'new-browser') {
            trigger = (
              <NewBrowserMenu project={browsers.project} browsers={browsers.list} onOpen={browsers.openNew} side="left">
                {trigger}
              </NewBrowserMenu>
            )
          }
          if (names) return <Fragment key={label}>{trigger}</Fragment>
          return (
            <Tooltip key={label}>
              {trigger}
              <TooltipContent side="left">{label}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>
    </div>
  )
}
