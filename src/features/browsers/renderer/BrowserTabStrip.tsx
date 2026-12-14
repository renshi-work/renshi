import type { ReactNode } from 'react'
import { GlobeIcon, Maximize2Icon, Minimize2Icon, PlusIcon, XIcon } from 'lucide-react'
import type { BrowserTab } from '../shared'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { isMac } from '@/lib/platform'
import { shortUrl } from '@/lib/artifacts'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

function tabLabel(tab: BrowserTab) {
  return tab.title || (tab.url ? shortUrl(tab.url) : 'New tab')
}

/**
 * The browser's tabs, above its toolbar, always shown, with New tab (+) right after the last one. The agent sees the
 * same tabs (Playwright MCP's browser_tabs) and the tab it selects becomes the active one here. The only tab has no ×.
 * Tooltips open above: below the strip the page's native view covers everything. At its end, Full screen; in full
 * screen the strip is the window's top bar (44 px, dragged by its empty space, clear of the window controls, no
 * tooltips) and the button, Exit full screen, carries the chat's dot (`dot`, its words in `dotLabel`).
 */
export function BrowserTabStrip({
  tabs,
  activeTab,
  onSelect,
  onClose,
  onNew,
  fullScreen = false,
  onToggleFullScreen,
  dot,
  dotLabel
}: {
  tabs: BrowserTab[]
  activeTab: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  fullScreen?: boolean
  onToggleFullScreen?: () => void
  /** In full screen: the chat's dot, drawn on the exit button, and what it says. */
  dot?: ReactNode
  dotLabel?: string
}) {
  // A tooltip, except in full screen: the strip is then the window's top bar, which has none. The trigger keeps its
  // element either way, so the focus stays on it.
  const tip = (trigger: ReactNode, content: ReactNode, key?: string) => (
    <Tooltip key={key}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      {!fullScreen && content}
    </Tooltip>
  )
  const toggleLabel = fullScreen ? ['Exit full screen', dotLabel].filter(Boolean).join(', ') : 'Full screen'
  return (
    <div className={cn('flex shrink-0 items-center gap-1 px-2', fullScreen ? cn('h-11 app-drag', isMac && 'pl-22') : 'h-9')}>
      <div role="tablist" aria-label="Browser tabs" className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto app-no-drag">
        {tabs.map((tab) => {
          const active = tab.id === activeTab
          const label = tabLabel(tab)
          return tip(
                <div
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  className={cn(
                    'group/tab flex h-7 w-52 min-w-20 cursor-default items-center gap-1.5 rounded-md pr-1 pl-2 text-xs outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
                    active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  )}
                  onClick={() => onSelect(tab.id)}
                  // Middle click closes, as in a browser.
                  onAuxClick={(e) => {
                    if (e.button === 1 && tabs.length > 1) onClose(tab.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
                    const at = tabs.findIndex((t) => t.id === tab.id)
                    const next = tabs[(at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
                    onSelect(next.id)
                    ;(e.currentTarget.parentElement?.children[tabs.indexOf(next)] as HTMLElement | undefined)?.focus()
                  }}
                >
                  {tab.loading ? (
                    <Spinner className="size-3.5 shrink-0" />
                  ) : tab.favicon ? (
                    <img src={tab.favicon} alt="" className="size-3.5 shrink-0 rounded-xs" />
                  ) : (
                    <GlobeIcon className="size-3.5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {tabs.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      tabIndex={-1}
                      aria-label={`Close ${label}`}
                      className={cn('size-5 shrink-0', !active && 'opacity-0 group-hover/tab:opacity-100')}
                      onClick={(e) => {
                        e.stopPropagation()
                        onClose(tab.id)
                      }}
                    >
                      <XIcon />
                    </Button>
                  )}
                </div>,
              <TooltipContent side="top" className="flex max-w-80 flex-col items-start gap-0.5">
                <span className="max-w-full truncate">{label}</span>
                {tab.url && <span className="max-w-full truncate opacity-70">{tab.url}</span>}
              </TooltipContent>,
              tab.id
            )
        })}
      </div>
      {tip(
        <Button variant="ghost" size="icon-sm" className="shrink-0 app-no-drag" aria-label="New tab" onClick={onNew}>
          <PlusIcon />
        </Button>,
        <TooltipContent side="top">
          New tab
          <Kbd>{shortcutLabel(SHORTCUTS.newBrowserTab.keys)}</Kbd>
        </TooltipContent>
      )}
      {onToggleFullScreen &&
        tip(
          <Button
            variant={fullScreen ? 'secondary' : 'ghost'}
            size="icon-sm"
            className="relative ml-auto shrink-0 app-no-drag"
            aria-pressed={fullScreen}
            aria-label={toggleLabel}
            onClick={onToggleFullScreen}
          >
            {fullScreen ? <Minimize2Icon /> : <Maximize2Icon />}
            {fullScreen && dot}
          </Button>,
          <TooltipContent side="top">
            Full screen
            <Kbd>{shortcutLabel(SHORTCUTS.browserFullScreen.keys)}</Kbd>
          </TooltipContent>
        )}
      {fullScreen && <TitleBarSpacer className="-mr-2" />}
    </div>
  )
}
