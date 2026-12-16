import { GlobeIcon, Minimize2Icon, PlusIcon } from 'lucide-react'
import type { BrowserTab } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { SubTab } from '@/components/SubTab'
import { SubTabRow } from '@/components/SubTabRow'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { isMac } from '@/lib/platform'
import { shortUrl } from '@/lib/artifacts'
import { cn } from '@/lib/utils'

function tabLabel(tab: BrowserTab) {
  return tab.title || (tab.url ? shortUrl(tab.url) : 'New tab')
}

/**
 * The browser's tabs, above its toolbar, with New tab (+) right after the last one; shown from two on (`toolbarPlaces`).
 * The agent sees the same tabs (Playwright MCP's browser_tabs) and the tab it selects becomes the active one here. As in
 * a browser, the tabs and New tab carry no tooltip. In full screen, where the only tab shows too (it has no ×), the strip
 * is the window's top bar (44 px, dragged by its empty space, clear of the window controls) and ends with Exit full
 * screen.
 */
export function BrowserTabStrip({
  tabs,
  activeTab,
  onSelect,
  onClose,
  onNew,
  fullScreen = false,
  onExitFullScreen
}: {
  tabs: BrowserTab[]
  activeTab: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  fullScreen?: boolean
  onExitFullScreen?: () => void
}) {
  return (
    <SubTabRow
      className={cn(fullScreen && 'h-11 app-drag', fullScreen && isMac && 'pl-22')}
      list={{ role: 'tablist', 'aria-label': 'Browser tabs', className: 'app-no-drag' }}
      tabs={tabs.map((tab) => {
        const active = tab.id === activeTab
        const label = tabLabel(tab)
        return (
          <SubTab
            key={tab.id}
            role="tab"
            data-focus-part="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            active={active}
            className="w-44 min-w-16"
            closeLabel={`Close ${label}`}
            closeTabIndex={-1}
            onClose={tabs.length > 1 ? () => onClose(tab.id) : undefined}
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
          </SubTab>
        )
      })}
    >
      <Button variant="ghost" size="icon-xs" className="shrink-0 app-no-drag" data-focus-part="new-tab" aria-label="New tab" onClick={onNew}>
        <PlusIcon />
      </Button>
      {fullScreen && onExitFullScreen && (
        <Button
          variant="secondary"
          size="icon-sm"
          className="ml-auto shrink-0 app-no-drag"
          data-focus-part="full-screen"
          aria-pressed
          aria-label="Exit full screen"
          onClick={onExitFullScreen}
        >
          <Minimize2Icon />
        </Button>
      )}
      {fullScreen && <TitleBarSpacer className="-mr-2" />}
    </SubTabRow>
  )
}
