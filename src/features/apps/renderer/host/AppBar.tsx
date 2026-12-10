import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, HouseIcon, MoreHorizontalIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { AppLogo } from '../AppLogo'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { useElementBelow } from '@/hooks/use-element-width'
import { AppPaneContext } from '../views/app-views'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'

/**
 * The page on screen, for Renshi's row and its actions (Add as view): the app's router gives it when the page runs in
 * Renshi's frame (`AppHost`), the page's reports when it runs in its own (`AppFrame`).
 */
export interface AppLocation {
  /** pathname + search */
  path: string
  /** Back (-1) / Forward (1). */
  go(delta: number): void
}

export const AppLocationContext = createContext<AppLocation>({ path: '/', go: () => {} })

export const useAppLocation = () => useContext(AppLocationContext)

/** Below this the row drops the path (a session's tab). */
const NARROW = 420

/**
 * Renshi's row above every app page, the same for every app and every place: the app's icon and the
 * view's (or app's) name (not where the place already names it), Back / Forward / Reload / Home on the app's router,
 * the page's address in a read-only field (not an input: a click copies it; not on a narrow row), the place's own
 * actions, ⋯. No background of its own, like the session browser's toolbar: it belongs to the pane, not over it.
 * It reads the page on screen from `AppLocationContext`; its actions and menu get the app's pane (`AppPaneContext`) for their dialogs.
 */
export function AppBar({
  icon,
  appName,
  title,
  subtitle,
  canBack,
  canForward,
  onReload,
  atHome,
  onHome,
  actions,
  menu,
  leading,
  trailing,
  chrome = false,
  className,
  named = true
}: {
  /** The manifest's icon (a data URL); the app's initial without. */
  icon?: string
  /** The app's name (the initial shown without an icon). */
  appName?: string
  title: string
  /** After the name, quiet: the installation's, when there are several. */
  subtitle?: string
  canBack: boolean
  canForward: boolean
  onReload: () => void
  /** On the view's homepage (Home is off). */
  atHome: boolean
  onHome: () => void
  /** "Add as view" (from Settings), and the Add view dialog. */
  actions?: ReactNode
  /** The ⋯ menu's items; no ⋯ without. */
  menu?: ReactNode
  /** Before the icon (the sidebar toggle of a full-screen page). */
  leading?: ReactNode
  /** After ⋯ (the room for the window's controls). */
  trailing?: ReactNode
  /** The window's title bar: as tall as the other screens' headers, and it drags the window. */
  chrome?: boolean
  className?: string
  /** The logo and the name; off where the place already shows them (a workspace tab's pill). */
  named?: boolean
}) {
  const { path, go } = useAppLocation()
  const [copied, setCopied] = useState(false)
  const copy = () =>
    report(navigator.clipboard.writeText(path).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }), 'Could not copy')
  const row = useRef<HTMLDivElement>(null)
  const narrow = useElementBelow(row, NARROW)
  const [pane, setPane] = useState<HTMLElement | null>(null)
  const measure = useCallback((el: HTMLDivElement | null) => {
    row.current = el
    setPane(el?.parentElement ?? null)
  }, [])

  return (
    <div
      ref={measure}
      data-slot="app-bar"
      className={cn('flex shrink-0 items-center gap-0.5 border-b pr-2', named ? 'pl-3' : 'pl-1.5', chrome ? 'h-11 app-drag' : 'h-9', className)}
    >
      <AppPaneContext.Provider value={pane}>
        {leading}
        {named && (
          <>
            <AppLogo icon={icon} name={appName ?? title} />
            <span className="ml-2 max-w-48 truncate text-xs font-semibold">{title}</span>
          </>
        )}
        {subtitle && <span className={cn('max-w-32 truncate text-xs text-muted-foreground', named && 'ml-1.5')}>{subtitle}</span>}
        <div className={cn('flex items-center app-no-drag', (named || subtitle) && 'ml-2')}>
          <Button variant="ghost" size="icon-xs" aria-label="Back" disabled={!canBack} onClick={() => go(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="Forward" disabled={!canForward} onClick={() => go(1)}>
            <ChevronRightIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="Reload" onClick={onReload}>
            <RotateCwIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="Homepage" disabled={atHome} onClick={onHome}>
            <HouseIcon />
          </Button>
        </div>
        {narrow ? (
          <span className="flex-1" />
        ) : (
          <>
            {/* Not a field (nothing to type, no caret): a ghost control like Back / Forward beside it, as tall, filled only on hover; it copies the address. */}
            <button
              type="button"
              aria-label="Copy this page's address"
              className="group/address mx-1 flex h-6 max-w-md min-w-0 cursor-default items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground transition-colors outline-none select-none app-no-drag hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onClick={copy}
            >
              {copied ? (
                <span className="flex items-center gap-1.5 text-foreground">
                  <CheckIcon className="size-3" />
                  Copied
                </span>
              ) : (
                <>
                  <span className="min-w-0 truncate">{path}</span>
                  <CopyIcon className="size-3 shrink-0 opacity-0 group-hover/address:opacity-100" />
                </>
              )}
            </button>
            <span className="flex-1" />
          </>
        )}
        <div className="flex items-center gap-0.5 app-no-drag">
          {actions}
          {menu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-xs" aria-label="More">
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56"
                // What an item opened took the focus (Rename's field, the Add view dialog): ⋯ must not take it back.
                onCloseAutoFocus={(e) => {
                  const focused = document.activeElement
                  if (focused && focused !== document.body) e.preventDefault()
                }}
              >
                {menu}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {trailing}
      </AppPaneContext.Provider>
    </div>
  )
}
