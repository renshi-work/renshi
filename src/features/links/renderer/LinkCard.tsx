import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { AppWindowIcon, CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, FileTextIcon, GlobeIcon, ImageDownIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import type { AppLinkTarget } from '@/lib/app-links'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { systemClient } from '@/lib/clients'
import { isWebUrl } from '../../../shared/core/links'
import { linksClient } from './client'
import { useDefaultBrowser, useWebBrowsers } from './use-web-browsers'

/** Resting on a link this long opens its card; sweeping across links opens none. */
const HOVER_OPEN_MS = 500
/** Leaving the link and the card closes it after this long (the way from one to the other). */
const HOVER_CLOSE_MS = 300
/** Resting on "Open in" this long opens its submenu (passing over it on the way to Copy link does not). */
const SUBMENU_OPEN_MS = 100
const COPIED_MS = 1500

/** Opens a link in the computer's default browser. */
export function openInDefaultBrowser(href: string) {
  void systemClient.openExternal(href).catch(() => undefined)
}

const bare = (address: string) => address.replace(/^https?:\/\//i, '').replace(/\/$/, '')
/** Whether a link's words are its address, its scheme left out or not (`www.acme.com`): no name for a tab. */
const isAddress = (words: string, href: string) => isWebUrl(words) || bare(words) === bare(href)

/** Opens a link in an installed app that knows it, its tab named after the link's words until the page says. */
export function openInLinkApp(app: AppLinkTarget, href: string, words: string | undefined) {
  app.open(words && !isAddress(words, href) ? words : undefined)
}

/** A plain click on a link: the first installed app that knows it, else the default browser. */
export function openLink(href: string, words: string | undefined, apps: AppLinkTarget[]) {
  if (apps[0]) openInLinkApp(apps[0], href, words)
  else openInDefaultBrowser(href)
}

/**
 * When a link's card is open, and for which link (`T`: an owner with many links has one card). `hover` cards close
 * when the pointer leaves and never take focus; `menu` ones (right-click, keyboard) stay.
 */
export function useLinkCard<T>() {
  const [state, setState] = useState<{ open: false | 'hover' | 'menu'; link: T | null }>({ open: false, link: null })
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const firstAction = useRef<HTMLButtonElement>(null)
  useOverlayHold(state.open === 'menu')

  const clearTimers = useCallback(() => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
  }, [])
  useEffect(() => clearTimers, [clearTimers])

  /** The link stays while the card leaves the screen. */
  const close = useCallback(() => {
    clearTimers()
    setState((s) => (s.open ? { ...s, open: false } : s))
  }, [clearTimers])
  const keepOpen = useCallback(() => clearTimeout(closeTimer.current), [])
  /** The pointer came to rest on a link: its card opens soon, unless one opened as a menu is there. */
  const rest = useCallback((link: T) => {
    clearTimeout(openTimer.current)
    openTimer.current = setTimeout(() => {
      clearTimeout(closeTimer.current)
      setState((s) => (s.open === 'menu' ? s : { open: 'hover', link }))
    }, HOVER_OPEN_MS)
  }, [])
  /** The pointer left the link. */
  const leave = useCallback(() => {
    clearTimers()
    closeTimer.current = setTimeout(() => setState((s) => (s.open === 'hover' ? { ...s, open: false } : s)), HOVER_CLOSE_MS)
  }, [clearTimers])
  const openMenu = useCallback(
    (link: T) => {
      clearTimers()
      // A card already there (open on hover) is not focused again by its popover.
      requestAnimationFrame(() => firstAction.current?.focus())
      setState({ open: 'menu', link })
    },
    [clearTimers]
  )
  return { ...state, firstAction, close, keepOpen, rest, leave, openMenu }
}

/** Up and down arrows walk the rows of a card or its submenu. */
function walkRows(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
  if (!step) return
  e.preventDefault()
  // The submenu is inside the card for React: its keys stay its own.
  e.stopPropagation()
  const rows = [...e.currentTarget.querySelectorAll('button')]
  rows[rows.indexOf(document.activeElement as HTMLButtonElement) + step]?.focus()
}

/**
 * The card on a link, in its popover: where it goes, the installed apps then the browsers that can open it, Copy link and,
 * where the link can be changed, Edit link and Remove link. A link to a file (`onOpenFile`) has Open alone before them.
 * `field` takes the card's place: the address being edited. `children` is the popover's anchor.
 */
export function LinkCardPopover({
  card,
  href,
  words,
  apps,
  onOpenInApp,
  onOpenFile,
  onEdit,
  onRemove,
  onSave,
  saveLabel,
  field,
  onEscaped,
  children
}: {
  card: Pick<ReturnType<typeof useLinkCard>, 'open' | 'firstAction' | 'close' | 'keepOpen' | 'leave'>
  href: string
  /** The link's own words; other than its URL (a labelled link), the card says where it goes. Absent: not plain text. */
  words: string | undefined
  /** The installed apps that know the link, the one a click opens first. */
  apps: AppLinkTarget[]
  /** Opens the link in Renshi's browser. Absent: no such row. */
  onOpenInApp?: (href: string) => void
  /** It names a file: opens it. No browser is offered. */
  onOpenFile?: () => void
  /** Puts the address field in the card's place (`field`). Absent: no such row. */
  onEdit?: () => void
  /** Takes the link off its words. */
  onRemove?: () => void
  /** Keeps what the link shows as a file of the document; `saveLabel` is the row's words. */
  onSave?: () => void
  saveLabel?: string
  field?: ReactNode
  /** Esc closed a card opened as a menu: the focus goes back where it was. */
  onEscaped: () => void
  children: ReactNode
}) {
  const escaped = useRef(false)
  const act = (action: () => void) => () => {
    card.close()
    action()
  }
  return (
    <Popover open={!!card.open} onOpenChange={(next) => !next && card.close()}>
      {children}
      <PopoverContent
        align="start"
        // Wider where rows name an installation: the end of the row is what tells them apart.
        padding="sm"
        className={cn('w-auto min-w-48 gap-1', field ? 'max-w-none' : apps.some((app) => app.installation) ? 'max-w-96' : 'max-w-72')}
        // Opened by resting the pointer it is passing, like a tooltip: Renshi's browser stays live
        // under it. Opened as a menu it counts as an overlay (`useOverlayHold` in `useLinkCard`).
        data-overlay-ignore=""
        onPointerEnter={card.keepOpen}
        onPointerLeave={card.leave}
        onKeyDown={walkRows}
        // Opened by resting the pointer: focus (and typing) stays where it was, in the composer.
        onOpenAutoFocus={(e) => card.open === 'hover' && e.preventDefault()}
        onEscapeKeyDown={() => {
          escaped.current = card.open === 'menu'
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (escaped.current) onEscaped()
          escaped.current = false
        }}
      >
        {field ?? (
        <LinkCard
          href={href}
          showUrl={words !== href}
          apps={apps}
          firstAction={card.firstAction}
          onOpenApp={(app) => act(() => openInLinkApp(app, href, words))()}
          onOpenDefault={act(() => openInDefaultBrowser(href))}
          onOpenInApp={onOpenInApp && act(() => onOpenInApp(href))}
          onOpenIn={(appId) => act(() => void linksClient.openIn(href, appId).catch(() => undefined))()}
          onOpenFile={onOpenFile && act(onOpenFile)}
          onEdit={onEdit}
          onRemove={onRemove && act(onRemove)}
          onSave={onSave && act(onSave)}
          saveLabel={saveLabel}
          onKeepOpen={card.keepOpen}
          onScheduleClose={card.leave}
        />
        )}
      </PopoverContent>
    </Popover>
  )
}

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
  onOpenFile,
  onEdit,
  onRemove,
  onSave,
  saveLabel,
  onKeepOpen,
  onScheduleClose
}: {
  href: string
  showUrl: boolean
  apps: AppLinkTarget[]
  firstAction: RefObject<HTMLButtonElement | null>
  onOpenApp: (app: AppLinkTarget) => void
  onOpenDefault: () => void
  onOpenInApp?: () => void
  onOpenIn: (appId: string) => void
  onOpenFile?: () => void
  onEdit?: () => void
  onRemove?: () => void
  onSave?: () => void
  saveLabel?: string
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
        {onOpenFile && (
          <Button ref={firstAction} variant="ghost" size="sm" className="justify-start" onClick={onOpenFile}>
            <FileTextIcon />
            <span className="truncate pr-3">Open</span>
            <Kbd className="ml-auto">Click</Kbd>
          </Button>
        )}
        {!onOpenFile && <>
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
                className="justify-start"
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
              padding="sm"
              className="w-auto max-w-56 min-w-36"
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
                walkRows(e)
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
        </>}
        <Button variant="ghost" size="sm" className="justify-start" onClick={copy}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        {(onSave || onEdit || onRemove) && <Separator className="my-1" />}
        {onSave && (
          <Button variant="ghost" size="sm" className="justify-start" onClick={onSave}>
            <ImageDownIcon />
            {saveLabel}
          </Button>
        )}
        {onEdit && (
          <Button variant="ghost" size="sm" className="justify-start" onClick={onEdit}>
            <PencilIcon />
            Edit link
          </Button>
        )}
        {onRemove && (
          <Button variant="ghost" size="sm" className="justify-start" onClick={onRemove}>
            <Trash2Icon />
            Remove link
          </Button>
        )}
      </div>
    </>
  )
}
