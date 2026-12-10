import { GlobeIcon, PlusIcon, XIcon } from 'lucide-react'
import type { BrowserTab } from '../shared'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ToolbarButton } from '@/components/ToolbarButton'
import { shortUrl } from '@/lib/artifacts'
import { cn } from '@/lib/utils'

function tabLabel(tab: BrowserTab) {
  return tab.title || (tab.url ? shortUrl(tab.url) : 'New tab')
}

/**
 * The browser's tabs, above its toolbar, always shown, with New tab (+) right after the last one. The agent sees the
 * same tabs (Playwright MCP's browser_tabs) and the tab it selects becomes the active one here. The only tab has no ×.
 * Tooltips open above: below the strip the page's native view covers everything.
 */
export function BrowserTabStrip({
  tabs,
  activeTab,
  onSelect,
  onClose,
  onNew
}: {
  tabs: BrowserTab[]
  activeTab: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
}) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 px-2">
      <div role="tablist" aria-label="Browser tabs" className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto">
        {tabs.map((tab) => {
          const active = tab.id === activeTab
          const label = tabLabel(tab)
          return (
            <Tooltip key={tab.id}>
              <TooltipTrigger asChild>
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
                </div>
              </TooltipTrigger>
              <TooltipContent side="top" className="flex max-w-80 flex-col items-start gap-0.5">
                <span className="max-w-full truncate">{label}</span>
                {tab.url && <span className="max-w-full truncate opacity-70">{tab.url}</span>}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>
      <ToolbarButton tooltip="New tab" shortcut={SHORTCUTS.newBrowserTab.keys} aria-label="New tab" onClick={onNew}>
        <PlusIcon />
      </ToolbarButton>
    </div>
  )
}
