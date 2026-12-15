import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { AppWindowIcon, CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, GlobeIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { useLinkApps, type AppLinkTarget } from '@/lib/app-links'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { isWebUrl } from '../../../shared/core/links'
import { linksClient } from './client'
import { LinkFavicon, LinkIcon } from './LinkFavicon'
import type { LinkAuthor } from './use-favicon'
import { useDefaultBrowser, useWebBrowsers } from './use-web-browsers'
import { systemClient } from '@/lib/clients'

/** Resting on a link this long opens its card; sweeping across links opens none. */
const HOVER_OPEN_MS = 500
/** Leaving the link and the card closes it after this long (the way from one to the other). */
const HOVER_CLOSE_MS = 300
/** Resting on "Open in" this long opens its submenu (passing over it on the way to Copy link does not). */
const SUBMENU_OPEN_MS = 100
const COPIED_MS = 1500

/**
 * A link in the chat thread. Click opens it in the computer's default browser; with
 * `onOpenInApp` (the chat has Renshi's browser), ⌘/Ctrl-click opens it there instead. Resting on it
 * or right-clicking shows a card with the URL (only when the link's words are something else:
 * a labelled link; two lines at most, Copy link has all of it), those two choices (the default browser by
 * name), every installed browser ("Open in ▸", the default too) and Copy link. Anything but an http(s) URL is a plain link that goes nowhere.
 * A link installed apps know (`useLinkApps`) opens in the first of them on a plain click; the card lists them first.
 * A web link starts with its site's icon; `author` says who wrote it, which decides whether the
 * site may be contacted for it (`useFavicon`). One an app knows starts with the app's logo, its site never asked.
 */
export function ChatLink({
  href,
  children,
  onOpenInApp,
  author,
  className
}: {
  href: string | undefined
  children: ReactNode
  author: LinkAuthor
  /** Opens the link in Renshi's browser (a new tab). Absent: the chat has no browser. */
  onOpenInApp?: (href: string) => void
  className?: string
}) {
  const web = isWebUrl(href)
  const apps = useLinkApps(href)
  // `hover` cards close when the pointer leaves and never take focus; `menu` ones (right-click, keyboard) stay.
  const [open, setOpen] = useState<false | 'hover' | 'menu'>(false)
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const linkRef = useRef<HTMLAnchorElement>(null)
  const firstAction = useRef<HTMLButtonElement>(null)
  const refocusLink = useRef(false)
  useOverlayHold(open === 'menu')

  useEffect(
    () => () => {
      clearTimeout(openTimer.current)
      clearTimeout(closeTimer.current)
    },
    []
  )

  const clearTimers = () => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
  }
  const close = () => {
    clearTimers()
    setOpen(false)
  }
  const keepOpen = () => clearTimeout(closeTimer.current)
  const scheduleClose = () => {
    clearTimeout(closeTimer.current)
    if (open === 'hover') closeTimer.current = setTimeout(close, HOVER_CLOSE_MS)
  }
  const openMenu = () => {
    clearTimers()
    if (open) requestAnimationFrame(() => firstAction.current?.focus())
    setOpen('menu')
  }

  if (!web) {
    return (
      <a href={href} className={className} onClick={(e) => e.preventDefault()}>
        {children}
      </a>
    )
  }

  const openDefault = () => {
    close()
    void systemClient.openExternal(href).catch(() => undefined)
  }
  const openInApp = () => {
    close()
    onOpenInApp?.(href)
  }
  const words = linkText(children)?.trim()
  const openApp = (app: AppLinkTarget) => {
    close()
    app.open(words && !isAddress(words, href) ? words : undefined)
  }
  const openIn = (appId: string) => {
    close()
    void linksClient.openIn(href, appId).catch(() => undefined)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLAnchorElement>) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      openMenu()
    }
  }

  return (
    <Popover open={!!open} onOpenChange={(next) => !next && close()}>
      <PopoverAnchor asChild>
        <a
          ref={linkRef}
          href={href}
          className={className}
          onClick={(e) => {
            e.preventDefault()
            const modified = e.metaKey || e.ctrlKey
            if (modified && onOpenInApp) openInApp()
            else if (!modified && apps[0]) openApp(apps[0])
            else openDefault()
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === 'touch') return
            clearTimeout(closeTimer.current)
            if (!open) openTimer.current = setTimeout(() => setOpen('hover'), HOVER_OPEN_MS)
          }}
          onPointerLeave={() => {
            clearTimeout(openTimer.current)
            scheduleClose()
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            openMenu()
          }}
          onKeyDown={onKeyDown}
        >
          {apps[0] ? <LinkIcon>{apps[0].icon}</LinkIcon> : <LinkFavicon url={href} author={author} />}
          {children}
        </a>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        // Wider where rows name an installation: the end of the row is what tells them apart.
        className={cn('w-auto min-w-48 gap-1 p-1', apps.some((app) => app.installation) ? 'max-w-96' : 'max-w-72')}
        // Opened by resting the pointer it is passing, like a tooltip: Renshi's browser stays live
        // under it. Opened as a menu it counts as an overlay (`useOverlayHold` above).
        data-overlay-ignore=""
        onPointerEnter={keepOpen}
        onPointerLeave={scheduleClose}
        // Opened by resting the pointer: focus (and typing) stays where it was, in the composer.
        onOpenAutoFocus={(e) => open === 'hover' && e.preventDefault()}
        onEscapeKeyDown={() => {
          refocusLink.current = open === 'menu'
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (refocusLink.current) linkRef.current?.focus()
          refocusLink.current = false
        }}
      >
        <LinkCard
          href={href}
          showUrl={words !== href}
          apps={apps}
          firstAction={firstAction}
          onOpenApp={openApp}
          onOpenDefault={openDefault}
          onOpenInApp={onOpenInApp && openInApp}
          onOpenIn={openIn}
          onKeepOpen={keepOpen}
          onScheduleClose={scheduleClose}
        />
      </PopoverContent>
    </Popover>
  )
}

/** The words of a link whose children are plain text (a bare URL, a markdown label); null for anything richer. */
function linkText(children: ReactNode): string | null {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children) && children.every((c) => typeof c === 'string' || typeof c === 'number')) return children.join('')
  return null
}

const bare = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/$/, '')
/** Whether a link's words are its address, its scheme left out or not (`www.acme.com`): no name for a tab. */
const isAddress = (words: string, href: string) => isWebUrl(words) || bare(words) === bare(href)

/** The card's contents, mounted only while it is open (so the browser list is read then, not per link). */
function LinkCard({
  href,
  showUrl,
  apps,
  firstAction,
  onOpenApp,
  onOpenDefault,
  onOpenInApp,
  onOpenIn,
  onKeepOpen,
  onScheduleClose
}: {
  href: string
  /** The link's own words are not its URL (a labelled link): the card says where it goes. */
  showUrl: boolean
  /** The installed apps that know the link, the one a click opens first. */
  apps: AppLinkTarget[]
  firstAction: RefObject<HTMLButtonElement | null>
  onOpenApp: (app: AppLinkTarget) => void
  onOpenDefault: () => void
  onOpenInApp?: () => void
  onOpenIn: (appId: string) => void
  onKeepOpen: () => void
  onScheduleClose: () => void
}) {
  // The "Open in" submenu: `hover` ones close when the pointer leaves and take no focus.
  const [othersOpen, setOthersOpen] = useState<false | 'hover' | 'menu'>(false)
  const [copied, setCopied] = useState(false)
  const othersTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const firstBrowser = useRef<HTMLButtonElement>(null)
  const othersButton = useRef<HTMLButtonElement>(null)
  const refocusOthers = useRef(false)
  const browsers = useWebBrowsers()
  const defaultBrowser = useDefaultBrowser()

  useEffect(
    () => () => {
      clearTimeout(othersTimer.current)
      clearTimeout(copiedTimer.current)
    },
    []
  )

  const hoverOthers = () => {
    onKeepOpen()
    clearTimeout(othersTimer.current)
    if (!othersOpen) othersTimer.current = setTimeout(() => setOthersOpen('hover'), SUBMENU_OPEN_MS)
  }
  const keepOthers = () => {
    onKeepOpen()
    clearTimeout(othersTimer.current)
  }
  const leaveOthers = () => {
    clearTimeout(othersTimer.current)
    if (othersOpen === 'hover') othersTimer.current = setTimeout(() => setOthersOpen(false), HOVER_CLOSE_MS)
  }
  const copy = () => {
    navigator.clipboard.writeText(href).then(
      () => {
        setCopied(true)
        clearTimeout(copiedTimer.current)
        copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS)
      },
      () => undefined
    )
  }

  return (
    <>
      {showUrl && (
        <>
          <p className="line-clamp-2 px-2 pt-1.5 pb-1 font-mono text-xs break-all text-muted-foreground contain-inline-size select-text">{href}</p>
          <Separator />
        </>
      )}
      <div className="flex flex-col">
        {apps.map((app, i) => (
          <Button key={app.id} ref={i === 0 ? firstAction : undefined} variant="ghost" size="sm" className="justify-start" onClick={() => onOpenApp(app)}>
            <span aria-hidden className="size-3.5 shrink-0">
              {app.icon}
            </span>
            <span className="truncate pr-3">
              Open in {app.app}
              {app.installation && <span className="text-muted-foreground">&ensp;{app.installation}</span>}
            </span>
            {i === 0 && <Kbd className="ml-auto">Click</Kbd>}
          </Button>
        ))}
        <Button ref={apps.length ? undefined : firstAction} variant="ghost" size="sm" className="justify-start" onClick={onOpenDefault}>
          <ExternalLinkIcon />
          <span className="truncate pr-3">Open in {defaultBrowser ?? 'default browser'}</span>
          {!apps.length && <Kbd className="ml-auto">Click</Kbd>}
        </Button>
        {onOpenInApp && (
          <Button variant="ghost" size="sm" className="justify-start" onClick={onOpenInApp}>
            <AppWindowIcon />
            <span className="truncate pr-3">Open in Renshi&apos;s browser</span>
            <Kbd className="ml-auto">{shortcutLabel('mod')}-click</Kbd>
          </Button>
        )}
        {browsers.length > 0 && (
          <Popover open={!!othersOpen} onOpenChange={(next) => !next && setOthersOpen(false)}>
            <PopoverAnchor asChild>
              <Button
                ref={othersButton}
                variant="ghost"
                size="sm"
                className={cn('justify-start', othersOpen && 'bg-muted')}
                aria-haspopup="menu"
                aria-expanded={!!othersOpen}
                onPointerEnter={hoverOthers}
                onPointerLeave={leaveOthers}
                onClick={() => {
                  clearTimeout(othersTimer.current)
                  setOthersOpen(othersOpen === 'menu' ? false : 'menu')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault()
                    clearTimeout(othersTimer.current)
                    setOthersOpen('menu')
                  }
                }}
              >
                <GlobeIcon />
                Open in
                <ChevronRightIcon className="ml-auto" />
              </Button>
            </PopoverAnchor>
            <PopoverContent
              side="right"
              align="start"
              sideOffset={6}
              alignOffset={-4}
              className="w-auto max-w-56 min-w-36 gap-0 p-1"
              data-overlay-ignore=""
              onPointerEnter={keepOthers}
              onPointerLeave={() => {
                leaveOthers()
                onScheduleClose()
              }}
              onOpenAutoFocus={(e) => {
                e.preventDefault()
                if (othersOpen === 'menu') requestAnimationFrame(() => firstBrowser.current?.focus())
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  refocusOthers.current = true
                  setOthersOpen(false)
                }
              }}
              onEscapeKeyDown={() => {
                refocusOthers.current = true
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                if (refocusOthers.current) othersButton.current?.focus()
                refocusOthers.current = false
              }}
            >
              {browsers.map((b, i) => (
                <Button
                  key={b.id}
                  ref={i === 0 ? firstBrowser : undefined}
                  variant="ghost"
                  size="sm"
                  className="justify-start"
                  onClick={() => onOpenIn(b.id)}
                >
                  {b.icon ? <img src={b.icon} alt="" className="size-3.5 shrink-0" draggable={false} /> : <GlobeIcon />}
                  <span className="truncate">{b.name}</span>
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        )}
        <Button variant="ghost" size="sm" className="justify-start" onClick={copy}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    </>
  )
}
